import { PetShopColors } from "@/constants/pet-shop-theme";
import {
  readAgendaCache,
  writeAgendaCache,
} from "@/services/agenda-cache";
import { subscribeAgendaRealtime } from "@/services/agenda-realtime";
import { setupAgendaPushNotifications } from "@/services/agenda-push-notifications";
import {
  createAppointment as createAppointmentRequest,
  clearApiCache,
  createAvailabilityBlock,
  createCustomer as createCustomerRequest,
  deleteAppointment as deleteAppointmentRequest,
  deleteCustomer as deleteCustomerRequest,
  deleteAvailabilityBlock,
  refreshAppointments,
  refreshAvailabilityBlocks,
  refreshCustomers,
  listAgendaNotifications,
  markAgendaNotificationRead,
  markAllAgendaNotificationsRead,
  rescheduleAppointment as rescheduleAppointmentRequest,
  updateAppointment as updateAppointmentRequest,
  updateAppointmentStatus as updateAppointmentStatusRequest,
  updateCustomer as updateCustomerRequest,
  type AppointmentRecord,
  type AvailabilityBlockRecord,
  type CustomerInput,
  type CustomerRecord,
  type AgendaNotificationRecord,
} from "@/services/api";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { styles } from "./styles";

type AppointmentFormMode = "create" | "edit" | "reschedule";
type HomeScreenProps = {
  darkMode?: boolean;
  onToggleTheme?: () => void;
};

type Appointment = AppointmentRecord;
type CustomerPetDraft = {
  id?: string;
  name: string;
  breed: string;
  size: "Pequeno" | "Medio" | "Grande";
  price: string;
  notes: string;
};

function AppointmentSeparator() {
  return <View style={{ height: 9 }} />;
}

const weekdayInitials = ["D", "S", "T", "Q", "Q", "S", "S"];
const serviceOptions = [
  "Banho e tosa",
  "Tosa higiênica",
  "Banho",
  "Corte de unha",
] as const;
const appointmentTimeOptions = Array.from({ length: 17 }, (_, index) => {
  const minutesInDay = 9 * 60 + index * 30;
  const hours = Math.floor(minutesInDay / 60);
  const minutes = minutesInDay % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
});

function formatDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function formatAppointmentDate(dateKey: string) {
  return new Intl.DateTimeFormat("pt-BR").format(parseDateKey(dateKey));
}

function formatPhoneInput(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (!digits) return "";
  const areaCode = digits.slice(0, 2);
  const subscriber = digits.slice(2);
  if (digits.length < 3) return `(${digits}`;
  if (subscriber.length <= 4) return `(${areaCode}) ${subscriber}`;
  const splitAt = digits.length > 10 ? 5 : 4;
  return `(${areaCode}) ${subscriber.slice(0, splitAt)}-${subscriber.slice(splitAt)}`;
}

function formatMoneyInput(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 9);
  if (!digits) return "";
  const amount = Number(digits) / 100;
  return `R$ ${amount.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatMoneyAmount(value: number) {
  return `R$ ${value.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function parseMoneyInput(value: string) {
  const digits = value.replace(/\D/g, "");
  return digits ? Number(digits) / 100 : 0;
}

function isPastSlot(date: Date, time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  const slotDate = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    hours,
    minutes,
  );
  return slotDate.getTime() <= Date.now();
}

function findNextAvailableSlot(
  appointments: AppointmentRecord[],
  availabilityBlocks: AvailabilityBlockRecord[],
  isLoadingAppointments: boolean,
  apiError: string,
) {
  if (isLoadingAppointments || apiError) return null;
  const startDate = new Date();
  const occupiedSlots = new Set(
    appointments.map((appointment) => `${appointment.date} ${appointment.time}`),
  );
  const blockedSlots = new Set(
    availabilityBlocks.map((block) => `${block.date} ${block.time ?? ""}`),
  );
  for (let dayOffset = 0; dayOffset < 366; dayOffset += 1) {
    const date = new Date(
      startDate.getFullYear(),
      startDate.getMonth(),
      startDate.getDate() + dayOffset,
    );
    const dateKey = formatDateKey(date);
    const time = appointmentTimeOptions.find(
      (candidate) =>
        !isPastSlot(date, candidate) &&
        !blockedSlots.has(`${dateKey} `) &&
        !blockedSlots.has(`${dateKey} ${candidate}`) &&
        !occupiedSlots.has(`${dateKey} ${candidate}`),
    );
    if (time) return { date, time };
  }
  return null;
}

function isPastDay(date: Date) {
  return formatDateKey(date) < formatDateKey(new Date());
}

function getMonthDays(month: Date) {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const firstWeekday = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();

  return Array.from({ length: 42 }, (_, index) => {
    const day = index - firstWeekday + 1;
    return day > 0 && day <= daysInMonth
      ? new Date(year, monthIndex, day)
      : null;
  });
}

const todayDateKey = formatDateKey(new Date());

const filters = ["Hoje", "Semana", "Mês", "Todos"] as const;

export default function HomeScreen({
  darkMode = true,
  onToggleTheme,
}: HomeScreenProps) {
  const [menuVisible, setMenuVisible] = useState(false);
  const [notificationsVisible, setNotificationsVisible] = useState(false);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [agendaNotifications, setAgendaNotifications] = useState<AgendaNotificationRecord[]>([]);
  const notificationLoadRevision = useRef(0);
  const unreadNotificationCount = agendaNotifications.filter((notification) => !notification.readAt).length;
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const appointmentsRef = useRef(appointments);
  const appointmentsRevision = useRef(0);
  const [availabilityBlocks, setAvailabilityBlocks] = useState<
    AvailabilityBlockRecord[]
  >([]);
  const availabilityBlocksRef = useRef(availabilityBlocks);
  const availabilityRevision = useRef(0);
  const [isLoadingAppointments, setIsLoadingAppointments] = useState(true);
  const [isLoadingCustomers, setIsLoadingCustomers] = useState(false);
  const [isSavingAppointment, setIsSavingAppointment] = useState(false);
  const [updatingAppointmentId, setUpdatingAppointmentId] = useState<string | null>(null);
  const [isDeletingAppointment, setIsDeletingAppointment] = useState(false);
  const [appointmentsError, setAppointmentsError] = useState("");
  const [availabilityError, setAvailabilityError] = useState("");
  const [customersError, setCustomersError] = useState("");
  const [formError, setFormError] = useState("");
  const [activeFilter, setActiveFilter] =
    useState<(typeof filters)[number]>("Hoje");
  const [homeTab, setHomeTab] = useState<"agenda" | "completed">("agenda");
  const [periodDate, setPeriodDate] = useState(() => new Date());
  const [allAppointmentsLimit, setAllAppointmentsLimit] = useState(10);
  const [historyVisible, setHistoryVisible] = useState(false);
  const [customerHistoryCustomer, setCustomerHistoryCustomer] =
    useState<CustomerRecord | null>(null);
  const [historyMonth, setHistoryMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [historyDate, setHistoryDate] = useState(todayDateKey);
  const [modalVisible, setModalVisible] = useState(false);
  const [customerModalVisible, setCustomerModalVisible] = useState(false);
  const [customerViewTab, setCustomerViewTab] = useState<"form" | "list">("form");
  const [availabilityModalVisible, setAvailabilityModalVisible] =
    useState(false);
  const [availabilityDate, setAvailabilityDate] = useState(() => new Date());
  const [availabilityTab, setAvailabilityTab] = useState<"block" | "history">("block");
  const [availabilityMonth, setAvailabilityMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [availabilityHistoryDate, setAvailabilityHistoryDate] = useState(() => new Date());
  const [availabilityHistoryMonth, setAvailabilityHistoryMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [availabilityReason, setAvailabilityReason] = useState("");
  const [isSavingAvailability, setIsSavingAvailability] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerNotes, setCustomerNotes] = useState("");
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(
    null,
  );
  const [customerPets, setCustomerPets] = useState<CustomerPetDraft[]>([
    { name: "", breed: "", size: "Medio", price: "", notes: "" },
  ]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const customersRef = useRef(customers);
  const customersRevision = useRef(0);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [selectedPetId, setSelectedPetId] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [selectedPetBreed, setSelectedPetBreed] = useState("");
  const [customerError, setCustomerError] = useState("");
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);
  const [returnToAppointment, setReturnToAppointment] = useState(false);
  const [formStep, setFormStep] = useState<1 | 2>(1);
  const [appointmentFormMode, setAppointmentFormMode] =
    useState<AppointmentFormMode>("create");
  const [editingAppointmentId, setEditingAppointmentId] = useState<
    string | null
  >(null);
  const [actionAppointment, setActionAppointment] =
    useState<Appointment | null>(null);
  const [actionCustomer, setActionCustomer] = useState<CustomerRecord | null>(null);
  const [customerToDelete, setCustomerToDelete] = useState<CustomerRecord | null>(null);
  const [isDeletingCustomer, setIsDeletingCustomer] = useState(false);
  const [appointmentToDelete, setAppointmentToDelete] =
    useState<Appointment | null>(null);
  const [timePickerOpen, setTimePickerOpen] = useState(false);
  const [petName, setPetName] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [appointmentTime, setAppointmentTime] = useState("14:30");
  const [selectedService, setSelectedService] = useState("Banho e tosa");
  const [servicePrice, setServicePrice] = useState("");
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [draftDate, setDraftDate] = useState(() => new Date());
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });

  const isDayBlocked = (date: string) =>
    availabilityBlocks.some((block) => block.date === date && !block.time);
  const isTimeBlocked = (date: string, time: string) =>
    isDayBlocked(date) ||
    availabilityBlocks.some(
      (block) => block.date === date && block.time === time,
    );
  const availabilityHistoryDateKey = formatDateKey(availabilityHistoryDate);
  const availabilityHistoryEntries = availabilityBlocks
    .filter((block) => block.date === availabilityHistoryDateKey)
    .sort((first, second) => (first.time ?? "").localeCompare(second.time ?? ""));
  const availabilityHistoryDateKeys = new Set(
    availabilityBlocks.map((block) => block.date),
  );
  const selectedAvailabilityDateKey = formatDateKey(availabilityDate);
  const selectedAvailabilityDayBlock = availabilityBlocks.find(
    (block) => block.date === selectedAvailabilityDateKey && !block.time,
  );

  function findFirstAvailableTime(date: Date, ignoredAppointmentId?: string) {
    const dateKey = formatDateKey(date);
    return appointmentTimeOptions.find(
      (time) =>
        !isPastSlot(date, time) &&
        !isTimeBlocked(dateKey, time) &&
        !appointments.some(
          (appointment) =>
            appointment.id !== ignoredAppointmentId &&
            appointment.date === dateKey &&
            appointment.time === time,
        ),
    );
  }

  const updateAppointments = useCallback((updater: (current: Appointment[]) => Appointment[]) => {
    const next = updater(appointmentsRef.current);
    appointmentsRef.current = next;
    setAppointments(next);
    void writeAgendaCache("appointments", next);
  }, []);

  const updateAvailabilityBlocks = useCallback((updater: (current: AvailabilityBlockRecord[]) => AvailabilityBlockRecord[]) => {
    const next = updater(availabilityBlocksRef.current);
    availabilityBlocksRef.current = next;
    setAvailabilityBlocks(next);
    void writeAgendaCache("availability", next);
  }, []);

  const updateCustomers = useCallback((updater: (current: CustomerRecord[]) => CustomerRecord[]) => {
    const next = updater(customersRef.current);
    customersRef.current = next;
    setCustomers(next);
    void writeAgendaCache("customers", next);
  }, []);

  const loadAppointments = useCallback(async (signal?: AbortSignal) => {
    const revision = appointmentsRevision.current;
    setIsLoadingAppointments(true);
    setAppointmentsError("");
    try {
      const result = await refreshAppointments(signal);
      if (!signal?.aborted && revision === appointmentsRevision.current) {
        updateAppointments(() => result);
      }
    } catch (error) {
      if (!signal?.aborted && revision === appointmentsRevision.current) {
        setAppointmentsError(error instanceof Error ? error.message : "Não foi possível carregar os agendamentos.");
      }
    } finally {
      if (!signal?.aborted) setIsLoadingAppointments(false);
    }
  }, [updateAppointments]);

  const loadAvailability = useCallback(async (signal?: AbortSignal) => {
    const revision = availabilityRevision.current;
    setAvailabilityError("");
    try {
      const result = await refreshAvailabilityBlocks(signal);
      if (!signal?.aborted && revision === availabilityRevision.current) {
        updateAvailabilityBlocks(() => result);
      }
    } catch (error) {
      if (!signal?.aborted && revision === availabilityRevision.current) {
        setAvailabilityError(error instanceof Error ? error.message : "Não foi possível carregar os bloqueios da agenda.");
      }
    }
  }, [updateAvailabilityBlocks]);

  const loadCustomers = useCallback(async (signal?: AbortSignal) => {
    const revision = customersRevision.current;
    setIsLoadingCustomers(true);
    setCustomersError("");
    try {
      const result = await refreshCustomers(signal);
      if (!signal?.aborted && revision === customersRevision.current) {
        updateCustomers(() => result);
      }
    } catch (error) {
      if (!signal?.aborted && revision === customersRevision.current) {
        setCustomersError(error instanceof Error ? error.message : "Não foi possível carregar os tutores.");
      }
    } finally {
      if (!signal?.aborted) setIsLoadingCustomers(false);
    }
  }, [updateCustomers]);

  const loadNotifications = useCallback(async () => {
    const revision = ++notificationLoadRevision.current;
    try {
      const notifications = await listAgendaNotifications();
      if (revision === notificationLoadRevision.current) {
        setAgendaNotifications(notifications);
      }
    } catch {
      // Notification history remains available on the server and can be reloaded later.
    }
  }, []);

  const openNotifications = useCallback(async () => {
    setNotificationsVisible(true);
    const revision = ++notificationLoadRevision.current;
    try {
      const notifications = await listAgendaNotifications();
      if (revision !== notificationLoadRevision.current) return;
      setAgendaNotifications(notifications);
      if (notifications.some((notification) => !notification.readAt)) {
        await markAllAgendaNotificationsRead();
        if (revision === notificationLoadRevision.current) {
          const viewedAt = new Date().toISOString();
          setAgendaNotifications(notifications.map((notification) => ({ ...notification, readAt: notification.readAt ?? viewedAt })));
        }
      }
    } catch {
      // Keep the center open so the user can retry by closing and opening it again.
    }
  }, []);

  useEffect(() => {
    if (!notificationsVisible) return;
    const refreshNotificationList = setInterval(() => void loadNotifications(), 10_000);
    return () => clearInterval(refreshNotificationList);
  }, [loadNotifications, notificationsVisible]);

  const refreshRemoteData = useCallback((categories: string[]) => {
    if (categories.includes("appointments")) clearApiCache("/appointments");
    if (categories.includes("availability")) clearApiCache("/availability-blocks");
    if (categories.includes("customers")) clearApiCache("/customers");
    if (categories.includes("appointments")) void loadAppointments();
    if (categories.includes("availability")) void loadAvailability();
    if (categories.includes("customers")) void loadCustomers();
    if (categories.includes("notifications")) void loadNotifications();
  }, [loadAppointments, loadAvailability, loadCustomers, loadNotifications]);

  useEffect(() => {
    if (!appointmentsError && !availabilityError && !customersError) return;
    const retry = setTimeout(() => {
      if (appointmentsError) void loadAppointments();
      if (availabilityError) void loadAvailability();
      if (customersError) void loadCustomers();
    }, 5_000);
    return () => clearTimeout(retry);
  }, [appointmentsError, availabilityError, customersError, loadAppointments, loadAvailability, loadCustomers]);

  useEffect(() => {
    if (realtimeConnected) return;
    const fallbackSync = setInterval(() => {
      if (AppState.currentState === "active") {
        refreshRemoteData(["appointments", "availability", "customers", "notifications"]);
      }
    }, 10_000);
    return () => clearInterval(fallbackSync);
  }, [realtimeConnected, refreshRemoteData]);

  useEffect(() => {
    const unsubscribeRealtime = subscribeAgendaRealtime(
      ({ categories }) => refreshRemoteData(categories),
      (state) => setRealtimeConnected(state === "connected"),
    );
    let unsubscribePush: () => void = () => {};
    let mounted = true;
    void setupAgendaPushNotifications(
      () => refreshRemoteData(["appointments", "availability", "customers", "notifications"]),
      () => { if (mounted) void openNotifications(); },
    ).then((unsubscribe) => {
      if (mounted) unsubscribePush = unsubscribe;
      else unsubscribe();
    }).catch(() => undefined);
    const notificationLoadTask = setTimeout(() => void loadNotifications(), 0);
    return () => {
      mounted = false;
      unsubscribeRealtime();
      unsubscribePush();
      clearTimeout(notificationLoadTask);
    };
  }, [loadNotifications, openNotifications, refreshRemoteData]);

  useEffect(() => {
    const controller = new AbortController();
    let isMounted = true;
    const task = setTimeout(() => {
      void Promise.all([
        readAgendaCache<AppointmentRecord>("appointments"),
        readAgendaCache<AvailabilityBlockRecord>("availability"),
        readAgendaCache<CustomerRecord>("customers"),
      ]).then(([cachedAppointments, cachedAvailability, cachedCustomers]) => {
        if (!isMounted || controller.signal.aborted) return;
        if (cachedAppointments !== null) {
          appointmentsRef.current = cachedAppointments;
          setAppointments(cachedAppointments);
        }
        if (cachedAvailability !== null) {
          availabilityBlocksRef.current = cachedAvailability;
          setAvailabilityBlocks(cachedAvailability);
        }
        if (cachedCustomers !== null) {
          customersRef.current = cachedCustomers;
          setCustomers(cachedCustomers);
        }
        void loadAppointments(controller.signal);
        void loadAvailability(controller.signal);
        void loadCustomers(controller.signal);
      });
    }, 0);
    return () => {
      clearTimeout(task);
      isMounted = false;
      controller.abort();
    };
  }, [loadAppointments, loadAvailability, loadCustomers]);

  const dateLabel = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
  })
    .format(selectedDate)
    .toUpperCase();

  const nextAvailableSlot = useMemo(
    () =>
      findNextAvailableSlot(
        appointments,
        availabilityBlocks,
        isLoadingAppointments,
        appointmentsError || availabilityError,
      ),
    [appointments, availabilityBlocks, isLoadingAppointments, appointmentsError, availabilityError],
  );
  const hasTimeConflict = useMemo(() => {
    const draftDateKey = formatDateKey(draftDate);
    return appointments.some(
      (appointment) =>
        appointment.id !== editingAppointmentId &&
        appointment.date === draftDateKey &&
        appointment.time === appointmentTime,
    ) || availabilityBlocks.some(
      (block) => block.date === draftDateKey && (!block.time || block.time === appointmentTime),
    );
  },
    [appointments, availabilityBlocks, draftDate, appointmentTime, editingAppointmentId],
  );
  const formServiceOptions = useMemo(
    () => serviceOptions.includes(selectedService as (typeof serviceOptions)[number])
      ? serviceOptions
      : [selectedService, ...serviceOptions],
    [selectedService],
  );
  const weekStart = new Date(periodDate);
  weekStart.setDate(periodDate.getDate() - ((periodDate.getDay() + 6) % 7));
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 6);
  const monthStart = new Date(periodDate.getFullYear(), periodDate.getMonth(), 1);
  const monthEnd = new Date(periodDate.getFullYear(), periodDate.getMonth() + 1, 0);
  const weekStartKey = formatDateKey(weekStart);
  const weekEndKey = formatDateKey(weekEnd);
  const monthStartKey = formatDateKey(monthStart);
  const monthEndKey = formatDateKey(monthEnd);
  const periodDateKey = formatDateKey(periodDate);
  const visibleAppointments = appointments
    .filter((appointment) => {
      if (homeTab === "completed" && appointment.status !== "Concluído") return false;
      if (homeTab === "agenda" && appointment.status === "Concluído") return false;
      if (activeFilter === "Hoje") return appointment.date === periodDateKey;
      if (activeFilter === "Semana") {
        return appointment.date >= weekStartKey && appointment.date <= weekEndKey;
      }
      if (activeFilter === "Mês") {
        return appointment.date >= monthStartKey && appointment.date <= monthEndKey;
      }
      return true;
    })
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  const displayedAppointments = activeFilter === "Todos"
    ? visibleAppointments.slice(0, allAppointmentsLimit)
    : visibleAppointments;
  const periodLabel = activeFilter === "Hoje"
    ? new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "long", year: "numeric" }).format(periodDate)
    : activeFilter === "Semana"
      ? `${new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short" }).format(weekStart)} – ${new Intl.DateTimeFormat("pt-BR", { day: "numeric", month: "short", year: "numeric" }).format(weekEnd)}`
      : new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(periodDate);
  const summaryLabel =
    activeFilter === "Hoje"
      ? "AGENDA DE HOJE"
      : activeFilter === "Semana"
        ? "AGENDA DA SEMANA"
        : activeFilter === "Todos"
          ? "TODOS OS AGENDAMENTOS"
          : "AGENDA DO MÊS";
  const nextAppointment = visibleAppointments.find(
    (appointment) =>
      appointment.status !== "Conclu\u00EDdo" &&
      !isPastSlot(parseDateKey(appointment.date), appointment.time),
  );
  const summaryRevenue = visibleAppointments.reduce(
    (total, appointment) => total + appointment.price,
    0,
  );
  const historyMonthPrefix = `${historyMonth.getFullYear()}-${String(historyMonth.getMonth() + 1).padStart(2, "0")}`;
  const historyAppointments = appointments.filter(
    (appointment) =>
      appointment.date.startsWith(historyMonthPrefix) &&
      appointment.date <= todayDateKey &&
      (!customerHistoryCustomer || appointment.customerId === customerHistoryCustomer.id),
  );
  const historyDayAppointments = historyAppointments
    .filter((appointment) => appointment.date === historyDate)
    .sort((a, b) => a.time.localeCompare(b.time));
  const historyRevenue = historyAppointments.reduce(
    (total, item) => total + item.price,
    0,
  );
  const serviceCounts = historyAppointments.reduce<Record<string, number>>(
    (counts, item) => {
      counts[item.service] = (counts[item.service] ?? 0) + 1;
      return counts;
    },
    {},
  );
  const mostPopularService = Object.entries(serviceCounts).sort(
    (a, b) => b[1] - a[1],
  )[0];
  const completedCount = historyAppointments.filter(
    (item) => item.status === "Concluído",
  ).length;
  const historyDates = new Set(historyAppointments.map((item) => item.date));

  function openCustomerHistory(customer: CustomerRecord) {
    const customerAppointments = appointments
      .filter(
        (appointment) =>
          appointment.customerId === customer.id &&
          appointment.date <= todayDateKey,
      )
      .sort((first, second) => second.date.localeCompare(first.date));
    const latestDate = customerAppointments[0]?.date ?? todayDateKey;
    const parsedLatestDate = parseDateKey(latestDate);
    setCustomerHistoryCustomer(customer);
    setHistoryDate(latestDate);
    setHistoryMonth(
      new Date(parsedLatestDate.getFullYear(), parsedLatestDate.getMonth(), 1),
    );
    setHistoryVisible(true);
  }

  function closeHistory() {
    setHistoryVisible(false);
    if (customerHistoryCustomer) {
      setCustomerHistoryCustomer(null);
      setCustomerModalVisible(true);
    }
  }

  function movePeriod(direction: -1 | 1) {
    setPeriodDate((current) => {
      if (activeFilter === "Hoje") {
        const next = new Date(current);
        next.setDate(next.getDate() + direction);
        return next;
      }
      if (activeFilter === "Semana") {
        const next = new Date(current);
        next.setDate(next.getDate() + direction * 7);
        return next;
      }
      return new Date(current.getFullYear(), current.getMonth() + direction, 1);
    });
    setAllAppointmentsLimit(10);
  }

  async function toggleAppointmentCompleted(appointment: Appointment) {
    if (updatingAppointmentId) return;
    const status = appointment.status === "Concluído" ? "Aguardando" : "Concluído";
    setUpdatingAppointmentId(appointment.id);
    setAppointmentsError("");
    try {
      const updated = await updateAppointmentStatusRequest(appointment.id, status);
      appointmentsRevision.current += 1;
      updateAppointments((current) => current.map((item) => item.id === updated.id ? updated : item));
      setActionAppointment(null);
    } catch (error) {
      setAppointmentsError(error instanceof Error ? error.message : "Não foi possível atualizar o atendimento.");
    } finally {
      setUpdatingAppointmentId(null);
    }
  }

  function moveHistoryMonth(direction: -1 | 1) {
    const next = new Date(
      historyMonth.getFullYear(),
      historyMonth.getMonth() + direction,
      1,
    );
    setHistoryMonth(next);
    setHistoryDate(formatDateKey(next));
  }
  function openAppointmentForm(
    mode: AppointmentFormMode,
    appointment?: Appointment,
  ) {
    void loadCustomers();
    const formDate = appointment
      ? parseDateKey(appointment.date)
      : selectedDate;
    const firstAvailableTime = findFirstAvailableTime(
      formDate,
      appointment?.id,
    );

    setAppointmentFormMode(mode);
    setFormStep(1);
    setEditingAppointmentId(appointment?.id ?? null);
    setPetName(appointment?.pet ?? "");
    setOwnerName(appointment?.owner ?? "");
    setOwnerPhone(formatPhoneInput(appointment?.phone ?? ""));
    setSelectedCustomerId("");
    setSelectedPetId("");
    setSelectedPetBreed(appointment?.breed ?? "");
    setSelectedService(appointment?.service ?? "Banho e tosa");
    setServicePrice(
      appointment?.price ? formatMoneyAmount(appointment.price) : "",
    );
    setDraftDate(formDate);
    setAppointmentTime(appointment?.time ?? firstAvailableTime ?? "");
    setFormError("");
    setTimePickerOpen(false);
    setCalendarMonth(new Date(formDate.getFullYear(), formDate.getMonth(), 1));
    setActionAppointment(null);
    setModalVisible(true);
  }

  function openNewAppointment() {
    openAppointmentForm("create");
  }

  function openNextAvailableAppointment() {
    const slot = findNextAvailableSlot(
      appointments,
      availabilityBlocks,
      isLoadingAppointments,
      appointmentsError || availabilityError,
    );
    if (!slot) {
      setAppointmentsError("NÃ£o hÃ¡ horÃ¡rios livres nos prÃ³ximos 12 meses.");
      return;
    }
    setAppointmentsError("");
    setSelectedDate(slot.date);
    openAppointmentForm("create");
    setDraftDate(slot.date);
    setAppointmentTime(slot.time);
    setCalendarMonth(
      new Date(slot.date.getFullYear(), slot.date.getMonth(), 1),
    );
  }

  function openCustomerForm(customer?: CustomerRecord) {
    void loadCustomers();
    setCustomerViewTab("form");
    setEditingCustomerId(customer?.id ?? null);
    setCustomerName(customer?.name ?? "");
    setCustomerPhone(formatPhoneInput(customer?.phone ?? ""));
    setCustomerNotes(customer?.notes ?? "");
    setCustomerPets(
      customer?.pets.length
        ? customer.pets.map((pet) => ({
            id: pet.id,
            name: pet.name,
            breed: pet.breed,
            size: pet.size,
            price: pet.price > 0 ? formatMoneyAmount(pet.price) : "",
            notes: pet.notes,
          }))
        : [{ name: "", breed: "", size: "Medio", price: "", notes: "" }],
    );
    setCustomerError("");
    setCustomerModalVisible(true);
  }

  async function saveAppointment() {
    const parsedPrice = parseMoneyInput(servicePrice);
    const ownerPhoneDigits = ownerPhone.replace(/\D/g, "");
    if (appointmentTime && isPastSlot(draftDate, appointmentTime)) {
      setFormError(
        "NÃ£o Ã© possÃ­vel agendar em uma data ou horÃ¡rio que jÃ¡ passou.",
      );
      setFormStep(1);
      return;
    }
    if (
      appointmentFormMode !== "reschedule" &&
      ownerPhoneDigits &&
      ![10, 11].includes(ownerPhoneDigits.length)
    ) {
      setFormError("Informe um telefone com DDD e 10 ou 11 dÃ­gitos.");
      setFormStep(2);
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice > 1000000) {
      setFormError("O valor do serviÃ§o deve ser de atÃ© R$ 1.000.000,00.");
      return;
    }
    if (
      (appointmentFormMode !== "reschedule" &&
        (!petName.trim() || !ownerName.trim())) ||
      !appointmentTime ||
      hasTimeConflict
    ) {
      return;
    }

    setIsSavingAppointment(true);
    setFormError("");
    try {
      const savedAppointment =
        appointmentFormMode === "create"
          ? await createAppointmentRequest({
              date: formatDateKey(draftDate),
              time: appointmentTime,
              petName: petName.trim(),
              ownerName: ownerName.trim(),
              serviceName: selectedService,
              price: parsedPrice,
              ...(selectedCustomerId ? { customerId: selectedCustomerId } : {}),
              ...(selectedPetId ? { petId: selectedPetId } : {}),
              ownerPhone,
              petBreed: selectedPetBreed,
            })
          : appointmentFormMode === "reschedule"
            ? editingAppointmentId
              ? await rescheduleAppointmentRequest(
                  editingAppointmentId,
                  {
                    date: formatDateKey(draftDate),
                    time: appointmentTime,
                  },
                )
              : null
            : editingAppointmentId
              ? await updateAppointmentRequest(
                  editingAppointmentId,
                  {
                    date: formatDateKey(draftDate),
                    time: appointmentTime,
                    petName: petName.trim(),
                    ownerName: ownerName.trim(),
                    serviceName: selectedService,
                    price: parsedPrice,
                    ...(selectedCustomerId
                      ? { customerId: selectedCustomerId }
                      : {}),
                    ...(selectedPetId ? { petId: selectedPetId } : {}),
                    ownerPhone,
                    petBreed: selectedPetBreed,
                  },
                )
              : null;

      if (!savedAppointment) {
        throw new Error("Não foi possível encontrar o agendamento.");
      }

      appointmentsRevision.current += 1;
      if (appointmentFormMode === "create" || appointmentFormMode === "edit") {
        customersRevision.current += 1;
      }
      updateAppointments((current) =>
        [
          ...current.filter(
            (appointment) => appointment.id !== savedAppointment.id,
          ),
          savedAppointment,
        ].sort(
          (first, second) =>
            first.date.localeCompare(second.date) ||
            first.time.localeCompare(second.time),
        ),
      );
      setSelectedDate(draftDate);
      setPetName("");
      setOwnerName("");
      setServicePrice("");
      setAppointmentTime("14:30");
      setFormStep(1);
      setTimePickerOpen(false);
      setSelectedService("Banho e tosa");
      setEditingAppointmentId(null);
      setAppointmentFormMode("create");
      setModalVisible(false);
      if (appointmentFormMode === "create" || appointmentFormMode === "edit") {
        void loadCustomers();
      }
    } catch (error) {
      void loadAppointments();
      if (appointmentFormMode === "create" || appointmentFormMode === "edit") {
        void loadCustomers();
      }
      setFormError(
        error instanceof Error
          ? error.message
          : "Não foi possível salvar o agendamento.",
      );
    } finally {
      setIsSavingAppointment(false);
    }
  }

  async function deleteAppointment() {
    if (!appointmentToDelete || isDeletingAppointment) return;

    setIsDeletingAppointment(true);
    try {
      await deleteAppointmentRequest(appointmentToDelete.id);
      appointmentsRevision.current += 1;
      updateAppointments((current) =>
        current.filter(
          (appointment) => appointment.id !== appointmentToDelete.id,
        ),
      );
      setAppointmentToDelete(null);
      setFormError("");
    } catch (error) {
      void loadAppointments();
      setFormError(
        error instanceof Error
          ? error.message
          : "Não foi possível excluir o agendamento.",
      );
    } finally {
      setIsDeletingAppointment(false);
    }
  }

  async function deleteCustomer() {
    if (!customerToDelete || isDeletingCustomer) return;

    setIsDeletingCustomer(true);
    setCustomerError("");
    try {
      await deleteCustomerRequest(customerToDelete.id);
      customersRevision.current += 1;
      updateCustomers((current) =>
        current.filter((customer) => customer.id !== customerToDelete.id),
      );
      if (selectedCustomerId === customerToDelete.id) {
        setSelectedCustomerId("");
        setSelectedPetId("");
        setOwnerName("");
        setOwnerPhone("");
        setPetName("");
        setSelectedPetBreed("");
        setServicePrice("");
      }
      setCustomerName("");
      setCustomerPhone("");
      setCustomerNotes("");
      setEditingCustomerId(null);
      setCustomerPets([{ name: "", breed: "", size: "Medio", price: "", notes: "" }]);
      setCustomerToDelete(null);
      setCustomerViewTab("list");
      setCustomerModalVisible(true);
    } catch (error) {
      void loadCustomers();
      setCustomerError(
        error instanceof Error
          ? error.message
          : "NÃ£o foi possÃ­vel excluir o cadastro do cliente.",
      );
    } finally {
      setIsDeletingCustomer(false);
    }
  }

  async function saveCustomer() {
    const customerPhoneDigits = customerPhone.replace(/\D/g, "");
    const input: CustomerInput = {
      name: customerName.trim(),
      phone: formatPhoneInput(customerPhone),
      notes: customerNotes.trim(),
      pets: customerPets
        .filter((pet) => pet.name.trim())
        .map((pet) => ({
          ...(pet.id ? { id: pet.id } : {}),
          name: pet.name.trim(),
          breed: pet.breed.trim(),
          size: pet.size,
          price: parseMoneyInput(pet.price),
          notes: pet.notes.trim(),
        })),
    };
    const hasInvalidPrice = customerPets.some((pet) => {
      const price = parseMoneyInput(pet.price);
      return !Number.isFinite(price) || price < 0 || price > 1000000;
    });
    if (
      input.name.length < 2 ||
      ![10, 11].includes(customerPhoneDigits.length) ||
      input.pets.length === 0 ||
      hasInvalidPrice
    ) {
      setCustomerError(
        hasInvalidPrice
          ? "Confira o valor informado para cada pet."
          : ![10, 11].includes(customerPhoneDigits.length)
            ? "Informe um telefone com DDD e 10 ou 11 dÃ­gitos."
            : "Informe nome, telefone e pelo menos um pet.",
      );
      return;
    }

    setIsSavingCustomer(true);
    setCustomerError("");
    try {
      const customer = editingCustomerId
        ? await updateCustomerRequest(editingCustomerId, input)
        : await createCustomerRequest(input);
      customersRevision.current += 1;
      updateCustomers((current) =>
        [...current.filter((item) => item.id !== customer.id), customer].sort(
          (a, b) => a.name.localeCompare(b.name),
        ),
      );
      setCustomerModalVisible(false);
      setEditingCustomerId(null);
      setCustomerName("");
      setCustomerPhone("");
      setCustomerNotes("");
      setCustomerPets([
        { name: "", breed: "", size: "Medio", price: "", notes: "" },
      ]);
      if (returnToAppointment) {
        selectCustomer(customer);
        if (customer.pets[0]) {
          setSelectedPetId(customer.pets[0].id);
          setPetName(customer.pets[0].name);
          setSelectedPetBreed(customer.pets[0].breed);
          setServicePrice(
            customer.pets[0].price > 0
              ? formatMoneyAmount(customer.pets[0].price)
              : "",
          );
        }
        setReturnToAppointment(false);
        setModalVisible(true);
      }
    } catch (error) {
      void loadCustomers();
      setCustomerError(
        error instanceof Error
          ? error.message
          : "Nao foi possivel salvar o tutor.",
      );
    } finally {
      setIsSavingCustomer(false);
    }
  }

  function selectCustomer(customer: CustomerRecord) {
    setSelectedCustomerId(customer.id);
    setSelectedPetId("");
    setOwnerName(customer.name);
    setOwnerPhone(formatPhoneInput(customer.phone));
    setPetName("");
    setSelectedPetBreed("");
  }

  function selectAvailabilityDate(date: Date) {
    const dateKey = formatDateKey(date);
    const blocksForDate = availabilityBlocks.filter(
      (block) => block.date === dateKey,
    );
    setAvailabilityDate(date);
    setAvailabilityReason(blocksForDate.find((block) => block.reason)?.reason ?? "");
    setFormError("");
  }

  function moveAvailabilityHistoryMonth(direction: -1 | 1) {
    const next = new Date(
      availabilityHistoryMonth.getFullYear(),
      availabilityHistoryMonth.getMonth() + direction,
      1,
    );
    setAvailabilityHistoryMonth(next);
    setAvailabilityHistoryDate(next);
  }

  async function saveAvailabilityChanges() {
    const date = formatDateKey(availabilityDate);
    const existingBlocks = availabilityBlocks.filter((block) => block.date === date);
    const dayBlock = existingBlocks.find((block) => !block.time);
    try {
      setIsSavingAvailability(true);
      let updatedBlocks: AvailabilityBlockRecord[] = [];
      if (dayBlock) {
        await deleteAvailabilityBlock(dayBlock.id);
      } else {
        updatedBlocks = [await createAvailabilityBlock({ date, time: null, reason: availabilityReason.trim() })];
      }
      setFormError("");
      availabilityRevision.current += 1;
      updateAvailabilityBlocks((current) => [
        ...current.filter((block) => block.date !== date),
        ...updatedBlocks,
      ]);
    } catch (error) {
      void loadAvailability();
      setFormError(
        error instanceof Error
          ? error.message
          : "Não foi possível salvar os bloqueios.",
      );
    } finally {
      setIsSavingAvailability(false);
    }
  }

  return (
    <View style={styles.container}>
      <StatusBar
        barStyle={darkMode ? "light-content" : "dark-content"}
      />
      <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
        <FlatList
          data={displayedAppointments}
          keyExtractor={(appointment) => appointment.id}
          renderItem={({ item: appointment }) => (
            <View style={styles.appointmentCard}>
              <View style={styles.appointmentCardTop}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={appointment.status === "Concluído" ? `Reabrir atendimento de ${appointment.pet}` : `Marcar atendimento de ${appointment.pet} como concluído`}
                  accessibilityState={{ checked: appointment.status === "Concluído", disabled: updatingAppointmentId !== null }}
                  disabled={updatingAppointmentId !== null}
                  onPress={() => void toggleAppointmentCompleted(appointment)}
                  style={[styles.completeButton, appointment.status === "Concluído" && styles.completeButtonChecked, updatingAppointmentId === appointment.id && styles.completeButtonBusy]}
                >
                  <Text style={[styles.completeButtonText, appointment.status === "Concluído" && styles.completeButtonTextChecked]}>{updatingAppointmentId === appointment.id ? "…" : appointment.status === "Concluído" ? "✓" : ""}</Text>
                </Pressable>
                <View style={styles.appointmentIdentity}>
                  <View style={styles.petNameRow}>
                    <Text style={styles.petName}>{appointment.pet}</Text>
                    {appointment.breed && appointment.breed !== "Sem raça informada" ? <Text style={styles.petBreed}>· {appointment.breed}</Text> : null}
                  </View>
                  <Text style={styles.appointmentOwner}>Tutor: {appointment.owner}</Text>
                </View>
                {appointment.status !== "Aguardando" ? (
                  <View style={[styles.statusBadge, appointment.status === "Em andamento" && styles.statusInProgress, appointment.status === "Concluído" && styles.statusDone]}>
                    <Text style={[styles.statusText, appointment.status === "Em andamento" && styles.statusInProgressText, appointment.status === "Concluído" && styles.statusDoneText]}>{appointment.status}</Text>
                  </View>
                ) : null}
                <Pressable accessibilityRole="button" accessibilityLabel={`Ações para ${appointment.pet}`} onPress={() => setActionAppointment(appointment)} style={styles.moreButton}>
                  <Text style={styles.moreIcon}>···</Text>
                </Pressable>
              </View>
              <View style={styles.appointmentCardDivider} />
              <View style={styles.appointmentMetaRow}>
                <View style={styles.appointmentMetaItem}>
                  <Text style={styles.appointmentMetaLabel}>HORÁRIO</Text>
                  <Text style={styles.appointmentMetaValue}>{appointment.time}</Text>
                </View>
                <View style={styles.appointmentMetaItem}>
                  <Text style={styles.appointmentMetaLabel}>DATA</Text>
                  <Text style={styles.appointmentMetaValue}>{formatAppointmentDate(appointment.date)}</Text>
                </View>
                <View style={[styles.appointmentMetaItem, styles.appointmentServiceItem]}>
                  <Text style={styles.appointmentMetaLabel}>SERVIÇO</Text>
                  <Text numberOfLines={1} style={styles.appointmentMetaValue}>{appointment.service}</Text>
                </View>
                <Text style={styles.appointmentPrice}>{appointment.price > 0 ? appointment.price.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : "Sem valor"}</Text>
              </View>
              </View>
          )}
          ItemSeparatorComponent={AppointmentSeparator}
          ListHeaderComponent={<><View style={styles.header}>
            <View style={styles.headerBrand}>
              <Text style={styles.eyebrow}>{dateLabel}</Text>
              <Text style={styles.greeting}>Pet Shop Quilate</Text>
              <Text style={styles.subheading}>
                Agenda e operação do seu pet shop.
              </Text>
            </View>
            <View style={styles.headerActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Notificações${unreadNotificationCount ? `, ${unreadNotificationCount} não lidas` : ""}`}
                onPress={() => void openNotifications()}
                style={styles.notificationButton}
              >
                <Text style={styles.notificationBell}>🔔</Text>
                {unreadNotificationCount > 0 ? (
                  <View style={styles.notificationBadge}>
                    <Text style={styles.notificationBadgeText}>{unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}</Text>
                  </View>
                ) : null}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Abrir menu"
                accessibilityState={{ expanded: menuVisible }}
                onPress={() => setMenuVisible((visible) => !visible)}
                style={styles.menuButton}
              >
                <View style={styles.avatar} accessibilityLabel="Pet Shop Quilate">
                <Image
                  accessibilityLabel="Calendário com cachorro e gato"
                  source={require("../../assets/images/home-avatar.png")}
                  style={styles.avatarImage}
                />
                <View style={styles.onlineDot} />
                </View>
              </Pressable>
              {menuVisible ? (
                <View style={styles.menuPopup}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={darkMode ? "Desativar modo escuro" : "Ativar modo escuro"}
                    onPress={onToggleTheme}
                    style={styles.menuItem}
                  >
                    <Text style={styles.menuItemText}>
                      {darkMode ? "Modo claro" : "Modo escuro"}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </View>

          <View style={styles.summaryRow}>
            <View style={[styles.summaryCard, styles.summaryMain]}>
              <View style={styles.summaryTopLine}>
                <Text style={styles.summaryLabel}>{summaryLabel}</Text>
                <Text style={styles.summaryIcon}>✳</Text>
              </View>
              <Text style={styles.summaryNumber}>{visibleAppointments.length}</Text>
              <Text style={styles.summaryCaption}>
                {visibleAppointments.length === 1 ? "atendimento" : "atendimentos"}
                {" · "}{formatMoneyAmount(summaryRevenue)} em serviços
              </Text>
              <View style={styles.summaryDivider} />
              <Text style={styles.summaryNextLabel}>PRÓXIMO ATENDIMENTO</Text>
              <Text style={styles.summaryNextText} numberOfLines={1}>
                {nextAppointment
                  ? `${nextAppointment.time} · ${nextAppointment.pet} · ${nextAppointment.owner}`
                  : "Nenhum atendimento pendente"}
              </Text>
              {nextAppointment && activeFilter !== "Hoje" ? (
                <Text style={styles.summaryNextDate}>
                  {formatAppointmentDate(nextAppointment.date)}
                </Text>
              ) : null}
            </View>
          </View>
          <View style={styles.sectionHeading}>
            <View style={styles.homeActionRow}>
              <Pressable
                style={[styles.addButton, styles.homeActionButton]}
                onPress={() => {
                  setCustomerHistoryCustomer(null);
                  setHistoryDate(todayDateKey);
                  setHistoryMonth(
                    new Date(
                      new Date().getFullYear(),
                      new Date().getMonth(),
                      1,
                    ),
                  );
                  setHistoryVisible(true);
                }}
              >
                <Text style={styles.addButtonText}>Histórico</Text>
              </Pressable>
              <Pressable
                style={[styles.addButton, styles.homeActionButton]}
                onPress={() => openCustomerForm()}
              >
                <Text style={styles.addButtonText}>Cadastro de cliente</Text>
              </Pressable>
              <Pressable
                style={[styles.addButton, styles.homeActionButton]}
                onPress={() => {
                  selectAvailabilityDate(availabilityDate);
                  setAvailabilityMonth(new Date(availabilityDate.getFullYear(), availabilityDate.getMonth(), 1));
                  setAvailabilityTab("block");
                  setAvailabilityModalVisible(true);
                }}
              >
                <Text style={styles.addButtonText}>Travar agenda</Text>
              </Pressable>
            </View>
          </View>

          {activeFilter !== "Todos" ? (
            <View style={styles.periodNavigation}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Período anterior"
                onPress={() => movePeriod(-1)}
                style={styles.periodArrow}
              >
                <Text style={styles.periodArrowText}>‹</Text>
              </Pressable>
              <Text style={styles.periodLabel}>{periodLabel}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Próximo período"
                onPress={() => movePeriod(1)}
                style={styles.periodArrow}
              >
                <Text style={styles.periodArrowText}>›</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.homeTabs}>
            {(["agenda", "completed"] as const).map((tab) => (
              <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: homeTab === tab }} onPress={() => setHomeTab(tab)} style={[styles.homeTab, homeTab === tab && styles.homeTabSelected]}>
                <Text style={[styles.homeTabText, homeTab === tab && styles.homeTabTextSelected]}>{tab === "agenda" ? "Agenda" : "✓ Concluídos"}</Text>
              </Pressable>
            ))}
          </View>
          {appointmentsError ? <Text accessibilityRole="alert" style={styles.appointmentUpdateError}>{appointmentsError}</Text> : null}
          <View style={styles.filterRow}>
            {filters.map((filter) => {
              const selected = activeFilter === filter;
              return (
                <Pressable
                  key={filter}
                  onPress={() => {
                    setActiveFilter(filter);
                    setAllAppointmentsLimit(10);
                  }}
                  style={[
                    styles.filterButton,
                    styles.filterButtonEqual,
                    selected && styles.filterButtonSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterText,
                      selected && styles.filterTextSelected,
                    ]}
                  >
                    {filter}
                  </Text>
                </Pressable>
              );
            })}
          </View></>}
          ListEmptyComponent={visibleAppointments.length === 0 ? <View style={styles.emptyState}>
                <Text style={styles.emptyText}>
                  {appointmentsError ||
                    (isLoadingAppointments
                      ? "Carregando agenda..."
                      : "Nenhum atendimento neste filtro.")}
                </Text>
                {appointmentsError ? (
                  <Pressable accessibilityRole="button" onPress={() => void loadAppointments()}>
                    <Text style={styles.customerChoiceText}>Tentar carregar novamente</Text>
                  </Pressable>
                ) : null}</View> : undefined}
          ListFooterComponent={<View>
            {activeFilter === "Todos" && displayedAppointments.length < visibleAppointments.length ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setAllAppointmentsLimit((current) => current + 10)}
                style={styles.loadMoreButton}
              >
                <Text style={styles.loadMoreText}>
                  Mostrar mais {Math.min(10, visibleAppointments.length - displayedAppointments.length)}
                  {` · ${displayedAppointments.length} de ${visibleAppointments.length}`}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                nextAvailableSlot
                  ? "Próximo horário livre " +
                    formatAppointmentDate(formatDateKey(nextAvailableSlot.date)) +
                    " às " +
                    nextAvailableSlot.time +
                    ". Toque para agendar."
                  : "Não há horários livres nos próximos 12 meses."
              }
              disabled={!nextAvailableSlot}
              onPress={openNextAvailableAppointment}
              style={styles.bottomNote}
            >
              <View style={styles.noteMark} />
              <Text style={styles.noteText}>
                {nextAvailableSlot
                  ? "Próximo horário livre: " +
                    formatAppointmentDate(formatDateKey(nextAvailableSlot.date)) +
                    " às " +
                    nextAvailableSlot.time
                  : "Não há horários livres nos próximos 12 meses."}
              </Text>
              <Text style={styles.noteArrow}>{"→"}</Text>
            </Pressable>
          </View>}
          contentContainerStyle={styles.content}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={7}
          removeClippedSubviews={Platform.OS === "android"}
          showsVerticalScrollIndicator={false}
        />
        <View style={styles.bottomActionBar}>
          <Pressable
            style={styles.newAppointmentButton}
            onPress={openNewAppointment}
          >
            <Text style={styles.newAppointmentButtonText}>+ Novo horario</Text>
          </Pressable>
        </View>
      </SafeAreaView>

      <Modal
        visible={notificationsVisible}
        animationType="slide"
        onRequestClose={() => setNotificationsVisible(false)}
      >
        <SafeAreaView style={styles.historySafeArea} edges={["top", "bottom"]}>
          <View style={styles.notificationCenter}>
            <View style={styles.historyHeader}>
              <Text style={styles.historyTitle}>Notificações</Text>
              <Pressable onPress={() => setNotificationsVisible(false)} style={styles.historyClose}>
                <Text style={styles.historyCloseText}>Fechar</Text>
              </Pressable>
            </View>
            {unreadNotificationCount > 0 ? (
              <Pressable
                style={styles.notificationMarkAll}
                onPress={() => {
                  void markAllAgendaNotificationsRead().then(() => {
                    setAgendaNotifications((current) => current.map((item) => ({ ...item, readAt: new Date().toISOString() })));
                  }).catch(() => loadNotifications());
                }}
              >
                <Text style={styles.customerChoiceText}>Marcar todas como lidas</Text>
              </Pressable>
            ) : null}
            <FlatList
              data={agendaNotifications}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.notificationList}
              ListEmptyComponent={<Text style={styles.historyEmpty}>Nenhuma notificação por enquanto.</Text>}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => {
                    if (!item.readAt) {
                      void markAgendaNotificationRead(item.id).then(() => {
                        setAgendaNotifications((current) => current.map((entry) => entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry));
                      }).catch(() => loadNotifications());
                    }
                  }}
                  style={[styles.notificationCard, !item.readAt && styles.notificationCardUnread]}
                >
                  <View style={styles.notificationTitleRow}>
                    <Text style={styles.notificationTitle}>{item.title}</Text>
                    {!item.readAt ? <View style={styles.notificationUnreadDot} /> : null}
                  </View>
                  <Text style={styles.notificationBody}>{item.body}</Text>
                  {item.petName || item.tutorName ? (
                    <Text style={styles.notificationDetail}>
                      {item.petName ? `Pet: ${item.petName}` : ""}{item.petName && item.tutorName ? " · " : ""}{item.tutorName ? `Tutor: ${item.tutorName}` : ""}
                    </Text>
                  ) : null}
                  {item.serviceName ? <Text style={styles.notificationDetail}>Serviço: {item.serviceName}</Text> : null}
                  {item.date ? <Text style={styles.notificationDetail}>Data: {formatAppointmentDate(item.date)}{item.time ? ` · ${item.time}` : ""}</Text> : null}
                  {item.reason ? <Text style={styles.notificationDetail}>Motivo: {item.reason}</Text> : null}
                  <Text style={styles.notificationTimestamp}>{new Date(item.createdAt).toLocaleString("pt-BR")}</Text>
                </Pressable>
              )}
            />
          </View>
        </SafeAreaView>
      </Modal>

      <Modal
        visible={historyVisible}
        animationType="slide"
        onRequestClose={closeHistory}
      >
        <SafeAreaView style={styles.historySafeArea} edges={["top", "bottom"]}>
          <ScrollView
            contentContainerStyle={styles.historyContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.historyHeader}>
              <View>
                <Text style={styles.historyTitle}>
                  {customerHistoryCustomer
                    ? `Histórico de ${customerHistoryCustomer.name}`
                    : "Histórico completo"}
                </Text>
                <Text style={styles.sectionCaption}>
                  {customerHistoryCustomer
                    ? "Serviços realizados até hoje"
                    : "Serviços registrados e visão geral"}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={closeHistory}
                style={styles.historyClose}
              >
                <Text style={styles.historyCloseText}>Fechar</Text>
              </Pressable>
            </View>
            <Text style={styles.sectionCaption}>
              Relatório de {new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(historyMonth)}
            </Text>
            <View style={styles.historyMetrics}>
              <View style={styles.historyMetric}>
                <Text style={styles.historyMetricValue}>
                  {historyAppointments.length}
                </Text>
                <Text style={styles.historyMetricLabel}>serviços</Text>
              </View>
              <View style={styles.historyMetric}>
                <Text style={styles.historyMetricValue}>
                  {formatMoneyAmount(historyRevenue)}
                </Text>
                <Text style={styles.historyMetricLabel}>valor agendado</Text>
              </View>
              <View style={styles.historyMetric}>
                <Text style={styles.historyMetricValue}>
                  {historyAppointments.length
                    ? formatMoneyAmount(historyRevenue / historyAppointments.length)
                    : formatMoneyAmount(0)}
                </Text>
                <Text style={styles.historyMetricLabel}>média por serviço</Text>
              </View>
              <View style={styles.historyMetric}>
                <Text style={styles.historyMetricValue}>{completedCount}</Text>
                <Text style={styles.historyMetricLabel}>concluídos</Text>
              </View>
            </View>
            <Text style={styles.historyInsight}>
              Serviço mais frequente:{" "}
              {mostPopularService
                ? `${mostPopularService[0]} (${mostPopularService[1]})`
                : "ainda sem registros"}
            </Text>
            <View style={styles.calendarHeader}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Mês anterior"
                onPress={() => moveHistoryMonth(-1)}
                style={styles.calendarNavButton}
              >
                <Text style={styles.calendarNavText}>‹</Text>
              </Pressable>
              <Text style={styles.calendarMonthLabel}>
                {new Intl.DateTimeFormat("pt-BR", {
                  month: "long",
                  year: "numeric",
                }).format(historyMonth)}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Próximo mês"
                onPress={() => moveHistoryMonth(1)}
                style={styles.calendarNavButton}
              >
                <Text style={styles.calendarNavText}>›</Text>
              </Pressable>
            </View>
            <View style={styles.calendarGrid}>
              {weekdayInitials.map((weekday, index) => (
                <View
                  key={`history-weekday-${index}`}
                  style={styles.calendarDayCell}
                >
                  <Text style={styles.calendarWeekday}>{weekday}</Text>
                </View>
              ))}
              {getMonthDays(historyMonth).map((date, index) => {
                if (!date)
                  return (
                    <View
                      key={`history-empty-${index}`}
                      style={styles.calendarDayCell}
                    />
                  );
                const dateKey = formatDateKey(date);
                const hasServices = historyDates.has(dateKey);
                const selected = historyDate === dateKey;
                return (
                  <Pressable
                    key={dateKey}
                    accessibilityRole="button"
                    accessibilityLabel={`${new Intl.DateTimeFormat("pt-BR", { dateStyle: "full" }).format(date)}${hasServices ? ", possui serviços" : ""}`}
                    accessibilityState={{ selected }}
                    onPress={() => setHistoryDate(dateKey)}
                    style={[
                      styles.calendarDayCell,
                      styles.calendarDayButton,
                      dateKey === todayDateKey && styles.calendarToday,
                      selected && styles.calendarSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.calendarDayText,
                        selected && styles.calendarSelectedText,
                      ]}
                    >
                      {date.getDate()}
                    </Text>
                    {hasServices && (
                      <View
                        style={[
                          styles.historyDayDot,
                          selected && styles.historyDayDotSelected,
                        ]}
                      />
                    )}
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.historyDayHeading}>
              <Text style={styles.historyDayTitle}>
                {new Intl.DateTimeFormat("pt-BR", { dateStyle: "full" }).format(
                  parseDateKey(historyDate),
                )}
              </Text>
              <Text style={styles.sectionCaption}>
                {historyDayAppointments.length}{" "}
                {historyDayAppointments.length === 1 ? "serviço" : "serviços"}
              </Text>
            </View>
            {historyDayAppointments.length ? (
              historyDayAppointments.map((appointment) => (
                <View
                  key={`history-${appointment.id}`}
                  style={styles.historyAppointment}
                >
                  <Text style={styles.historyAppointmentTime}>
                    {appointment.time}
                  </Text>
                  <View style={styles.historyAppointmentDetails}>
                    <Text style={styles.historyAppointmentName}>
                      {appointment.pet} · {appointment.service}
                    </Text>
                    <Text style={styles.historyAppointmentMeta}>
                      {appointment.owner} · {appointment.status}
                    </Text>
                  </View>
                  <Text style={styles.historyAppointmentPrice}>
                    {formatMoneyAmount(appointment.price)}
                  </Text>
                </View>
              ))
            ) : (
              <Text style={styles.historyEmpty}>
                Nenhum serviço registrado neste dia.
              </Text>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>

      <Modal
        visible={
          modalVisible ||
          actionAppointment !== null ||
          appointmentToDelete !== null ||
          actionCustomer !== null ||
          customerToDelete !== null
        }
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (customerToDelete) {
            setCustomerToDelete(null);
            setCustomerError("");
            setCustomerModalVisible(true);
          } else if (actionCustomer) {
            setActionCustomer(null);
            setCustomerModalVisible(true);
          } else if (appointmentToDelete) {
            setAppointmentToDelete(null);
          } else if (actionAppointment) {
            setActionAppointment(null);
          } else {
            setModalVisible(false);
          }
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.keyboardAvoiding}
        >
          <View style={styles.modalBackdrop}>
            {actionCustomer ? (
              <View style={[styles.modalCard, styles.actionCard]}>
                <Text style={styles.modalEyebrow}>CLIENTE</Text>
                <Text style={styles.modalTitle}>{actionCustomer.name}</Text>
                <Text style={styles.actionDescription}>
                  {formatPhoneInput(actionCustomer.phone)}
                </Text>
                <Pressable
                  onPress={() => {
                    const customer = actionCustomer;
                    setActionCustomer(null);
                    openCustomerForm(customer);
                  }}
                  style={styles.actionButton}
                >
                  <Text style={styles.actionButtonText}>Editar cliente</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    const customer = actionCustomer;
                    setActionCustomer(null);
                    openCustomerHistory(customer);
                  }}
                  style={styles.actionButton}
                >
                  <Text style={styles.actionButtonText}>Histórico do cliente</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setCustomerToDelete(actionCustomer);
                    setActionCustomer(null);
                    setCustomerError("");
                  }}
                  style={[styles.actionButton, styles.deleteActionButton]}
                >
                  <Text style={styles.deleteActionText}>Excluir cliente</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setActionCustomer(null);
                    setCustomerModalVisible(true);
                  }}
                  style={styles.cancelActionButton}
                >
                  <Text style={styles.cancelActionText}>Cancelar</Text>
                </Pressable>
              </View>
            ) : customerToDelete ? (
              <View style={[styles.modalCard, styles.confirmCard]}>
                <Text style={styles.modalEyebrow}>CONFIRMAR EXCLUSÃO</Text>
                <Text style={styles.modalTitle}>Excluir cliente?</Text>
                <Text style={styles.actionDescription}>
                  O cadastro de {customerToDelete.name} e seus pets será removido. Os agendamentos existentes permanecem.
                </Text>
                {customerError ? (
                  <Text accessibilityRole="alert" style={styles.formError}>
                    {customerError}
                  </Text>
                ) : null}
                <View style={styles.confirmActions}>
                  <Pressable
                    onPress={() => {
                      setCustomerToDelete(null);
                      setCustomerError("");
                      setCustomerModalVisible(true);
                    }}
                    disabled={isDeletingCustomer}
                    style={styles.cancelConfirmButton}
                  >
                    <Text style={styles.cancelActionText}>Manter</Text>
                  </Pressable>
                  <Pressable
                    onPress={deleteCustomer}
                    disabled={isDeletingCustomer}
                    style={styles.confirmDeleteButton}
                  >
                    <Text style={styles.confirmDeleteText}>
                      {isDeletingCustomer ? "Excluindo..." : "Excluir"}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : actionAppointment ? (
              <View style={[styles.modalCard, styles.actionCard]}>
                <Text style={styles.modalEyebrow}>AGENDAMENTO</Text>
                <Text style={styles.modalTitle}>
                  {actionAppointment?.pet ?? ""}
                </Text>
                <Text style={styles.actionDescription}>
                  {actionAppointment &&
                    `${formatAppointmentDate(actionAppointment.date)} · ${actionAppointment.time}`}
                </Text>
                <Pressable onPress={() => actionAppointment && void toggleAppointmentCompleted(actionAppointment)} style={styles.actionButton}>
                  <Text style={styles.actionButtonText}>{actionAppointment?.status === "Concluído" ? "Reabrir atendimento" : "✓ Marcar como concluído"}</Text>
                </Pressable>
                <Pressable
                  onPress={() =>
                    actionAppointment &&
                    openAppointmentForm("edit", actionAppointment)
                  }
                  style={styles.actionButton}
                >
                  <Text style={styles.actionButtonText}>
                    Editar agendamento
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() =>
                    actionAppointment &&
                    openAppointmentForm("reschedule", actionAppointment)
                  }
                  style={styles.actionButton}
                >
                  <Text style={styles.actionButtonText}>Remarcar</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setAppointmentToDelete(actionAppointment);
                    setActionAppointment(null);
                  }}
                  style={[styles.actionButton, styles.deleteActionButton]}
                >
                  <Text style={styles.deleteActionText}>
                    Excluir agendamento
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setActionAppointment(null)}
                  style={styles.cancelActionButton}
                >
                  <Text style={styles.cancelActionText}>Cancelar</Text>
                </Pressable>
              </View>
            ) : appointmentToDelete ? (
              <View style={[styles.modalCard, styles.confirmCard]}>
                <Text style={styles.modalEyebrow}>CONFIRMAR EXCLUSÃO</Text>
                <Text style={styles.modalTitle}>Excluir agendamento?</Text>
                <Text style={styles.actionDescription}>
                  {appointmentToDelete &&
                    `${appointmentToDelete.pet} · ${formatAppointmentDate(appointmentToDelete.date)} às ${appointmentToDelete.time}`}
                </Text>
                {formError ? (
                  <Text accessibilityRole="alert" style={styles.formError}>
                    {formError}
                  </Text>
                ) : null}
                <View style={styles.confirmActions}>
                  <Pressable
                    onPress={() => {
                      setAppointmentToDelete(null);
                      setFormError("");
                    }}
                    style={styles.cancelConfirmButton}
                  >
                    <Text style={styles.cancelActionText}>Manter</Text>
                  </Pressable>
                  <Pressable
                    onPress={deleteAppointment}
                    disabled={isDeletingAppointment}
                    style={[styles.confirmDeleteButton, isDeletingAppointment && styles.saveButtonDisabled]}
                  >
                    <Text style={styles.confirmDeleteText}>{isDeletingAppointment ? "Excluindo..." : "Excluir"}</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <ScrollView
                style={styles.modalCard}
                contentContainerStyle={styles.modalContent}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                <View style={styles.modalHeading}>
                  <View>
                    <Text style={styles.modalEyebrow}>AGENDA</Text>
                    <Text style={styles.modalTitle}>
                      {formStep === 2 && appointmentFormMode !== "reschedule"
                        ? "Tutor e pet"
                        : appointmentFormMode === "create"
                          ? "Novo horário"
                          : appointmentFormMode === "edit"
                            ? "Editar agendamento"
                            : "Remarcar agendamento"}
                    </Text>
                    {appointmentFormMode !== "reschedule" && (
                      <Text style={styles.stepIndicator}>
                        Etapa {formStep} de 2
                      </Text>
                    )}
                  </View>
                  {formError ? (
                    <Text accessibilityRole="alert" style={styles.formError}>
                      {formError}
                    </Text>
                  ) : null}
                  <Pressable
                    onPress={() => setModalVisible(false)}
                    style={styles.closeButton}
                    accessibilityLabel="Fechar"
                  >
                    <Text style={styles.closeButtonText}>×</Text>
                  </Pressable>
                </View>
                {formStep === 1 && (
                  <>
                    <Text style={styles.inputLabel}>Data do atendimento</Text>
                    <View style={styles.calendarHeader}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Mês anterior"
                        onPress={() =>
                          setCalendarMonth(
                            (current) =>
                              new Date(
                                current.getFullYear(),
                                current.getMonth() - 1,
                                1,
                              ),
                          )
                        }
                        style={styles.calendarNavButton}
                      >
                        <Text style={styles.calendarNavText}>‹</Text>
                      </Pressable>
                      <Text style={styles.calendarMonthLabel}>
                        {new Intl.DateTimeFormat("pt-BR", {
                          month: "long",
                          year: "numeric",
                        }).format(calendarMonth)}
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Próximo mês"
                        onPress={() =>
                          setCalendarMonth(
                            (current) =>
                              new Date(
                                current.getFullYear(),
                                current.getMonth() + 1,
                                1,
                              ),
                          )
                        }
                        style={styles.calendarNavButton}
                      >
                        <Text style={styles.calendarNavText}>›</Text>
                      </Pressable>
                    </View>
                    <View style={styles.calendarGrid}>
                      {weekdayInitials.map((weekday, index) => (
                        <View
                          key={`weekday-${index}`}
                          style={styles.calendarDayCell}
                        >
                          <Text style={styles.calendarWeekday}>{weekday}</Text>
                        </View>
                      ))}
                      {getMonthDays(calendarMonth).map((date, index) => {
                        if (!date) {
                          return (
                            <View
                              key={`empty-${index}`}
                              style={styles.calendarDayCell}
                            />
                          );
                        }

                        const isSelected =
                          formatDateKey(date) === formatDateKey(draftDate);
                        const isToday = formatDateKey(date) === todayDateKey;
                        const dateKey = formatDateKey(date);
                        const dayBlocked = isDayBlocked(dateKey);
                        const datePassed = isPastDay(date);
                        const dateName = new Intl.DateTimeFormat("pt-BR", {
                          dateStyle: "full",
                        }).format(date);

                        return (
                          <Pressable
                            key={formatDateKey(date)}
                            accessibilityRole="button"
                            accessibilityLabel={
                              datePassed
                                ? `${dateName}, data passada`
                                : dayBlocked
                                  ? `${dateName}, bloqueado`
                                  : dateName
                            }
                            accessibilityState={{ selected: isSelected }}
                            disabled={datePassed}
                            onPress={() => {
                              setDraftDate(date);
                            }}
                            style={[
                              styles.calendarDayCell,
                              styles.calendarDayButton,
                              isToday && styles.calendarToday,
                              isSelected && styles.calendarSelected,
                              dayBlocked && styles.calendarBlockedDay,
                            ]}
                          >
                            <Text
                              style={[
                                styles.calendarDayText,
                                isSelected && styles.calendarSelectedText,
                                dayBlocked && styles.calendarBlockedText,
                              ]}
                            >
                              {date.getDate()}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <Text style={styles.selectedDateLabel}>
                      Selecionado:{" "}
                      {new Intl.DateTimeFormat("pt-BR", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      }).format(draftDate)}
                    </Text>
                    {isDayBlocked(formatDateKey(draftDate)) && (
                      <View style={styles.availabilityReasonBubble}>
                        <Text style={styles.availabilityReasonText}>
                          {availabilityBlocks.find(
                            (block) =>
                              block.date === formatDateKey(draftDate) &&
                              !block.time,
                          )?.reason || "Dia bloqueado na agenda."}
                        </Text>
                      </View>
                    )}
                    <Text style={styles.inputLabel}>Serviço</Text>
                    <View style={styles.serviceOptions}>
                      {formServiceOptions.map((service) => {
                        const selected = selectedService === service;
                        return (
                          <Pressable
                            key={service}
                            accessibilityRole="radio"
                            accessibilityState={{ selected }}
                            onPress={() => setSelectedService(service)}
                            style={[
                              styles.serviceOption,
                              selected && styles.serviceOptionSelected,
                            ]}
                          >
                            <Text
                              style={[
                                styles.serviceOptionText,
                                selected && styles.serviceOptionTextSelected,
                              ]}
                            >
                              {service}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <Text style={styles.inputLabel}>Horário</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded: timePickerOpen }}
                      onPress={() => setTimePickerOpen((current) => !current)}
                      style={styles.timePickerTrigger}
                    >
                      <Text style={styles.timePickerValue}>
                        {appointmentTime || "Escolher horário"}
                      </Text>
                    </Pressable>
                    {timePickerOpen && (
                      <View style={styles.timeSlotsGrid}>
                        {appointmentTimeOptions.map((time) => {
                          const blocked = isTimeBlocked(
                            formatDateKey(draftDate),
                            time,
                          );
                          const timeHasPassed = isPastSlot(draftDate, time);
                          const occupied =
                            blocked ||
                            timeHasPassed ||
                            appointments.some(
                              (appointment) =>
                                appointment.id !== editingAppointmentId &&
                                appointment.date === formatDateKey(draftDate) &&
                                appointment.time === time,
                            );
                          const selected = appointmentTime === time;

                          return (
                            <Pressable
                              key={time}
                              accessibilityRole="button"
                              accessibilityLabel={
                                blocked
                                  ? `${time}, bloqueado`
                                  : timeHasPassed
                                    ? `${time}, horÃ¡rio passado`
                                    : occupied
                                      ? `${time}, ocupado`
                                      : `Selecionar ${time}`
                              }
                              accessibilityState={{
                                selected,
                                disabled: occupied,
                              }}
                              disabled={occupied}
                              onPress={() => {
                                setAppointmentTime(time);
                                setTimePickerOpen(false);
                              }}
                              style={[
                                styles.timeSlot,
                                selected && styles.timeSlotSelected,
                                occupied && styles.timeSlotOccupied,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.timeSlotText,
                                  selected && styles.timeSlotTextSelected,
                                  occupied && styles.timeSlotTextOccupied,
                                ]}
                              >
                                {time}
                              </Text>
                              {occupied && (
                                <Text style={styles.timeSlotOccupiedLabel}>
                                  {blocked ? "Bloqueado" : "Ocupado"}
                                </Text>
                              )}
                            </Pressable>
                          );
                        })}
                      </View>
                    )}
                    {hasTimeConflict && (
                      <Text style={styles.formError}>
                        {isTimeBlocked(
                          formatDateKey(draftDate),
                          appointmentTime,
                        )
                          ? "Este dia ou horario esta bloqueado."
                          : "Ja existe um agendamento nesse horario."}
                      </Text>
                    )}
                    {appointmentFormMode === "reschedule" ? (
                      <Pressable
                        onPress={saveAppointment}
                        disabled={
                          isSavingAppointment ||
                          !appointmentTime ||
                          hasTimeConflict ||
                          isDayBlocked(formatDateKey(draftDate))
                        }
                        style={[
                          styles.saveButton,
                          (isSavingAppointment ||
                            !appointmentTime ||
                            hasTimeConflict ||
                            isDayBlocked(formatDateKey(draftDate))) &&
                            styles.saveButtonDisabled,
                        ]}
                      >
                        <Text style={styles.saveButtonText}>
                          {isSavingAppointment
                            ? "Salvando..."
                            : "Confirmar remarcacao"}
                        </Text>
                      </Pressable>
                    ) : (
                      <Pressable
                        onPress={() => {
                          if (!hasTimeConflict && appointmentTime)
                            setFormStep(2);
                        }}
                        disabled={
                          !appointmentTime ||
                          hasTimeConflict ||
                          isPastSlot(draftDate, appointmentTime) ||
                          isDayBlocked(formatDateKey(draftDate))
                        }
                        style={[
                          styles.saveButton,
                          (!appointmentTime ||
                            hasTimeConflict ||
                            isPastSlot(draftDate, appointmentTime) ||
                            isDayBlocked(formatDateKey(draftDate))) &&
                            styles.saveButtonDisabled,
                        ]}
                      >
                        <Text style={styles.saveButtonText}>Continuar</Text>
                      </Pressable>
                    )}
                  </>
                )}
                {formStep === 2 && appointmentFormMode !== "reschedule" && (
                  <>
                    <Text style={styles.inputLabel}>Usar tutor cadastrado</Text>
                    {isLoadingCustomers ? <Text style={styles.emptyText}>Carregando tutores…</Text> : null}
                    {customersError ? (
                      <Pressable accessibilityRole="button" onPress={() => void loadCustomers()}>
                        <Text style={styles.customerChoiceText}>Não foi possível carregar. Tentar novamente</Text>
                      </Pressable>
                    ) : null}
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.customerChoices}
                    >
                      {customers.map((customer) => (
                        <Pressable
                          key={customer.id}
                          onPress={() => selectCustomer(customer)}
                          style={[
                            styles.customerChoice,
                            selectedCustomerId === customer.id &&
                              styles.serviceOptionSelected,
                          ]}
                        >
                          <Text style={styles.customerChoiceText}>
                            {customer.name}
                          </Text>
                        </Pressable>
                      ))}
                      <Pressable
                        onPress={() => {
                          setReturnToAppointment(true);
                          setModalVisible(false);
                          openCustomerForm();
                        }}
                        style={styles.customerChoice}
                      >
                        <Text style={styles.customerChoiceText}>
                          + Novo tutor
                        </Text>
                      </Pressable>
                    </ScrollView>
                    {customers.find(
                      (customer) => customer.id === selectedCustomerId,
                    )?.pets.length ? (
                      <View style={styles.petChoiceList}>
                        <Text style={styles.inputLabel}>Escolha o pet</Text>
                        {customers
                          .find(
                            (customer) => customer.id === selectedCustomerId,
                          )
                          ?.pets.map((pet) => (
                            <Pressable
                              key={pet.id}
                              onPress={() => {
                                setSelectedPetId(pet.id);
                                setPetName(pet.name);
                                setSelectedPetBreed(pet.breed);
                                setServicePrice(
                                  pet.price > 0
                                    ? formatMoneyAmount(pet.price)
                                    : "",
                                );
                              }}
                              style={[
                                styles.customerChoice,
                                selectedPetId === pet.id &&
                                  styles.serviceOptionSelected,
                              ]}
                            >
                              <Text style={styles.customerChoiceText}>
                                {pet.name}
                                {pet.breed ? ` - ${pet.breed}` : ""}
                                {` · ${pet.size === "Medio" ? "Médio" : pet.size}`}
                              </Text>
                            </Pressable>
                          ))}
                      </View>
                    ) : null}
                    <Text style={styles.selectedDateLabel}>
                      {new Intl.DateTimeFormat("pt-BR", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      }).format(draftDate)}{" "}
                      - {appointmentTime} - {selectedService}
                    </Text>
                    <Text style={styles.inputLabel}>Nome do tutor</Text>
                    <TextInput
                      value={ownerName}
                      onChangeText={setOwnerName}
                      placeholder="Ex.: Ana Souza"
                      style={styles.input}
                      autoCapitalize="words"
                    />
                    <Text style={styles.inputLabel}>Telefone do tutor</Text>
                    <TextInput
                      value={ownerPhone}
                      onChangeText={(value) =>
                        setOwnerPhone(formatPhoneInput(value))
                      }
                      placeholder="(00) 00000-0000"
                      style={styles.input}
                      keyboardType="phone-pad"
                      maxLength={15}
                    />
                    <Text style={styles.inputLabel}>Nome do pet</Text>
                    <TextInput
                      value={petName}
                      onChangeText={setPetName}
                      placeholder="Ex.: Bento"
                      style={styles.input}
                      autoCapitalize="words"
                    />
                    <Text style={styles.inputLabel}>Raça</Text>
                    <TextInput
                      value={selectedPetBreed}
                      onChangeText={setSelectedPetBreed}
                      placeholder="Ex.: Golden Retriever"
                      style={styles.input}
                    />
                    <Text style={styles.inputLabel}>Valor do servico (R$)</Text>
                    <TextInput
                      value={servicePrice}
                      onChangeText={(value) =>
                        setServicePrice(formatMoneyInput(value))
                      }
                      placeholder="Ex.: 80,00"
                      style={styles.input}
                      keyboardType="decimal-pad"
                      accessibilityLabel="Valor do servico em reais"
                    />
                    <View style={styles.formStepActions}>
                      <Pressable
                        onPress={() => setFormStep(1)}
                        style={styles.stepBackButton}
                      >
                        <Text style={styles.stepBackButtonText}>Voltar</Text>
                      </Pressable>
                      <Pressable
                        onPress={saveAppointment}
                        disabled={
                          isSavingAppointment ||
                          !petName.trim() ||
                          !ownerName.trim() ||
                          !Number.isFinite(parseMoneyInput(servicePrice))
                        }
                        style={[
                          styles.saveButton,
                          (isSavingAppointment ||
                            !petName.trim() ||
                            !ownerName.trim() ||
                            !Number.isFinite(
                              Number(parseMoneyInput(servicePrice)),
                            )) &&
                            styles.saveButtonDisabled,
                        ]}
                      >
                        <Text style={styles.saveButtonText}>
                          {isSavingAppointment
                            ? "Salvando..."
                            : appointmentFormMode === "create"
                              ? "Adicionar a agenda"
                              : "Salvar alteracoes"}
                        </Text>
                      </Pressable>
                    </View>
                  </>
                )}
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <Modal
        visible={customerModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => {
          setCustomerModalVisible(false);
          if (returnToAppointment) {
            setReturnToAppointment(false);
            setModalVisible(true);
          }
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.keyboardAvoiding}
        >
          <View style={styles.modalBackdrop}>
            <ScrollView
              style={styles.modalCard}
              contentContainerStyle={styles.modalContent}
              keyboardShouldPersistTaps="handled"
            >
              <View style={styles.modalHeading}>
                <View>
                  <Text style={styles.modalEyebrow}>CLIENTES</Text>
                  <Text style={styles.modalTitle}>
                    {customerViewTab === "list"
                      ? "Clientes cadastrados"
                      : editingCustomerId
                        ? "Editar cadastro do cliente"
                        : "Cadastrar tutor"}
                  </Text>
                </View>
                <Pressable
                  onPress={() => {
                    setCustomerModalVisible(false);
                    if (returnToAppointment) {
                      setReturnToAppointment(false);
                      setModalVisible(true);
                    }
                  }}
                  style={styles.closeButton}
                  accessibilityLabel="Fechar cadastro"
                >
                  <Text style={styles.closeButtonText}>X</Text>
                </Pressable>
              </View>
              <View style={styles.customerTabs}>
                {(["list", "form"] as const).map((tab) => (
                  <Pressable
                    key={tab}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: customerViewTab === tab }}
                    onPress={() => {
                      setCustomerViewTab(tab);
                      setCustomerError("");
                      if (tab === "form" && !editingCustomerId) {
                        setCustomerName("");
                        setCustomerPhone("");
                        setCustomerNotes("");
                        setCustomerPets([{ name: "", breed: "", size: "Medio", price: "", notes: "" }]);
                      }
                    }}
                    style={[styles.customerTab, customerViewTab === tab && styles.customerTabActive]}
                  >
                    <Text style={[styles.customerTabText, customerViewTab === tab && styles.customerTabTextActive]}>
                      {tab === "list" ? `Clientes (${customers.length})` : "Cadastrar cliente"}
                    </Text>
                  </Pressable>
                ))}
              </View>
              {customerViewTab === "form" ? <>
              <Text style={styles.inputLabel}>Nome do tutor</Text>
              <TextInput
                value={customerName}
                onChangeText={setCustomerName}
                placeholder="Nome completo"
                placeholderTextColor={PetShopColors.brownMuted}
                style={styles.input}
                autoCapitalize="words"
              />
              <Text style={styles.inputLabel}>Telefone</Text>
              <TextInput
                value={customerPhone}
                onChangeText={(value) =>
                  setCustomerPhone(formatPhoneInput(value))
                }
                placeholder="(00) 00000-0000"
                placeholderTextColor={PetShopColors.brownMuted}
                style={styles.input}
                keyboardType="phone-pad"
                maxLength={15}
              />
              <Text style={styles.inputLabel}>Observacao do tutor</Text>
              <TextInput
                value={customerNotes}
                onChangeText={setCustomerNotes}
                placeholder="Informacoes importantes sobre o tutor"
                placeholderTextColor={PetShopColors.brownMuted}
                style={[styles.input, styles.multilineInput]}
                multiline
                textAlignVertical="top"
              />
              {customerPets.map((pet, index) => (
                <View key={`pet-form-${index}`} style={styles.customerPetForm}>
                  <Text style={styles.inputLabel}>Pet {index + 1}</Text>
                  <TextInput
                    value={pet.name}
                    onChangeText={(value) =>
                      setCustomerPets((current) =>
                        current.map((item, itemIndex) =>
                          itemIndex === index ? { ...item, name: value } : item,
                        ),
                      )
                    }
                    placeholder="Nome do pet"
                    placeholderTextColor={PetShopColors.brownMuted}
                    style={styles.input}
                    autoCapitalize="words"
                  />
                  <TextInput
                    value={pet.breed}
                    onChangeText={(value) =>
                      setCustomerPets((current) =>
                        current.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, breed: value }
                            : item,
                        ),
                      )
                    }
                    placeholder="Raça"
                    placeholderTextColor={PetShopColors.brownMuted}
                    style={styles.input}
                  />
                  <Text style={styles.inputLabel}>Porte</Text>
                  <View style={styles.petSizeOptions}>
                    {(["Pequeno", "Medio", "Grande"] as const).map((size) => (
                      <Pressable
                        key={size}
                        onPress={() =>
                          setCustomerPets((current) =>
                            current.map((item, itemIndex) =>
                              itemIndex === index ? { ...item, size } : item,
                            ),
                          )
                        }
                        style={[
                          styles.customerChoice,
                          pet.size === size && styles.serviceOptionSelected,
                        ]}
                      >
                        <Text style={styles.customerChoiceText}>
                          {size === "Medio" ? "Médio" : size}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  <TextInput
                    value={pet.price}
                    onChangeText={(value) =>
                      setCustomerPets((current) =>
                        current.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, price: formatMoneyInput(value) }
                            : item,
                        ),
                      )
                    }
                    placeholder="Valor do servico (R$)"
                    placeholderTextColor={PetShopColors.brownMuted}
                    style={styles.input}
                    keyboardType="decimal-pad"
                  />
                  <TextInput
                    value={pet.notes}
                    onChangeText={(value) =>
                      setCustomerPets((current) =>
                        current.map((item, itemIndex) =>
                          itemIndex === index
                            ? { ...item, notes: value }
                            : item,
                        ),
                      )
                    }
                    placeholder="Observacao sobre o pet"
                    placeholderTextColor={PetShopColors.brownMuted}
                    style={[styles.input, styles.multilineInput]}
                    multiline
                    textAlignVertical="top"
                  />
                </View>
              ))}
              <Pressable
                onPress={() =>
                  setCustomerPets((current) => [
                    ...current,
                    {
                      name: "",
                      breed: "",
                      size: "Medio",
                      price: "",
                      notes: "",
                    },
                  ])
                }
                style={styles.addPetButton}
              >
                <Text style={styles.stepBackButtonText}>
                  + Adicionar outro pet
                </Text>
              </Pressable>
              {customerError ? (
                <Text accessibilityRole="alert" style={styles.formError}>
                  {customerError}
                </Text>
              ) : null}
              <Pressable
                onPress={saveCustomer}
                disabled={isSavingCustomer}
                style={[
                  styles.saveButton,
                  isSavingCustomer && styles.saveButtonDisabled,
                ]}
              >
                <Text style={styles.saveButtonText}>
                  {isSavingCustomer
                    ? "Salvando..."
                    : editingCustomerId
                      ? "Salvar alterações"
                      : "Salvar tutor e pets"}
                </Text>
              </Pressable>
              </> : (
              <View style={styles.savedCustomersList}>
              {customers.length > 0 ? (
                <>
                  {customers.map((customer) => (
                    <View key={customer.id} style={styles.savedCustomerItem}>
                      <View style={styles.savedCustomerHeader}>
                        <Text
                          numberOfLines={1}
                          style={[styles.customerChoiceText, { flex: 1 }]}
                        >
                          {customer.name}
                          <Text style={{ color: PetShopColors.petAccent, fontWeight: "700" }}>
                            {` · ${customer.pets.map((pet) => pet.name).join(", ")}`}
                          </Text>
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Mais opções para ${customer.name}`}
                          onPress={() => {
                            setCustomerModalVisible(false);
                            setActionCustomer(customer);
                          }}
                          style={styles.moreButton}
                        >
                          <Text style={styles.moreIcon}>⋮</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))}
                </>
              ) : (
                <Text style={styles.historyEmpty}>{isLoadingCustomers ? "Carregando clientes..." : "Nenhum cliente cadastrado. Use a aba Cadastrar cliente para começar."}</Text>
              )}
              </View>
              )}
              {customersError ? (
                <Pressable accessibilityRole="button" onPress={() => void loadCustomers()}>
                  <Text style={styles.customerChoiceText}>Não foi possível carregar os tutores. Tentar novamente</Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <Modal
        visible={availabilityModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setAvailabilityModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={styles.keyboardAvoiding}
        >
          <View style={styles.modalBackdrop}>
            <ScrollView
              style={styles.modalCard}
              contentContainerStyle={styles.modalContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              <View style={styles.modalHeading}>
                <View>
                  <Text style={styles.modalEyebrow}>DISPONIBILIDADE</Text>
                  <Text style={styles.modalTitle}>Travar agenda</Text>
                </View>
                <Pressable
                  onPress={() => setAvailabilityModalVisible(false)}
                  style={styles.closeButton}
                  accessibilityLabel="Fechar bloqueio da agenda"
                >
                  <Text style={styles.closeButtonText}>X</Text>
                </Pressable>
              </View>
              <View style={styles.availabilityTabs}>
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: availabilityTab === "block" }}
                  onPress={() => setAvailabilityTab("block")}
                  style={[
                    styles.availabilityTab,
                    availabilityTab === "block" && styles.availabilityTabActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.availabilityTabText,
                      availabilityTab === "block" && styles.availabilityTabTextActive,
                    ]}
                  >
                    Travar agenda
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: availabilityTab === "history" }}
                  onPress={() => setAvailabilityTab("history")}
                  style={[
                    styles.availabilityTab,
                    availabilityTab === "history" && styles.availabilityTabActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.availabilityTabText,
                      availabilityTab === "history" && styles.availabilityTabTextActive,
                    ]}
                  >
                    Histórico
                  </Text>
                </Pressable>
              </View>
              {availabilityTab === "history" ? (
                <>
                  <Text style={styles.sectionCaption}>
                    Consulte os dias e horários bloqueados e seus motivos.
                  </Text>
                  <View style={styles.calendarHeader}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Mês anterior do histórico"
                      onPress={() => moveAvailabilityHistoryMonth(-1)}
                      style={styles.calendarNavButton}
                    >
                      <Text style={styles.calendarNavText}>‹</Text>
                    </Pressable>
                    <Text style={styles.calendarMonthLabel}>
                      {new Intl.DateTimeFormat("pt-BR", {
                        month: "long",
                        year: "numeric",
                      }).format(availabilityHistoryMonth)}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Próximo mês do histórico"
                      onPress={() => moveAvailabilityHistoryMonth(1)}
                      style={styles.calendarNavButton}
                    >
                      <Text style={styles.calendarNavText}>›</Text>
                    </Pressable>
                  </View>
                  <View style={styles.calendarGrid}>
                    {weekdayInitials.map((weekday, index) => (
                      <View
                        key={`availability-history-weekday-${index}`}
                        style={styles.calendarDayCell}
                      >
                        <Text style={styles.calendarWeekday}>{weekday}</Text>
                      </View>
                    ))}
                    {getMonthDays(availabilityHistoryMonth).map((date, index) => {
                      if (!date) {
                        return (
                          <View
                            key={`availability-history-empty-${index}`}
                            style={styles.calendarDayCell}
                          />
                        );
                      }

                      const dateKey = formatDateKey(date);
                      const hasBlocks = availabilityHistoryDateKeys.has(dateKey);
                      const dayBlocked = isDayBlocked(dateKey);
                      const selected = dateKey === availabilityHistoryDateKey;
                      return (
                        <Pressable
                          key={dateKey}
                          accessibilityRole="button"
                          accessibilityLabel={`${new Intl.DateTimeFormat("pt-BR", { dateStyle: "full" }).format(date)}${dayBlocked ? ", bloqueado o dia inteiro" : hasBlocks ? ", possui horários bloqueados" : ""}`}
                          accessibilityState={{ selected }}
                          onPress={() => setAvailabilityHistoryDate(date)}
                          style={[
                            styles.calendarDayCell,
                            styles.calendarDayButton,
                            dateKey === todayDateKey && styles.calendarToday,
                            hasBlocks && styles.availabilityHistoryMarked,
                            selected && (hasBlocks
                              ? styles.availabilityHistoryMarkedSelected
                              : styles.calendarSelected),
                          ]}
                        >
                          <Text
                            style={[
                              styles.calendarDayText,
                              hasBlocks && styles.availabilityHistoryMarkedText,
                              selected && !hasBlocks && styles.calendarSelectedText,
                            ]}
                          >
                            {date.getDate()}
                          </Text>
                          {hasBlocks ? <View style={styles.availabilityHistoryDot} /> : null}
                        </Pressable>
                      );
                    })}
                  </View>
                  <Text style={styles.selectedDateLabel}>
                    {new Intl.DateTimeFormat("pt-BR", { dateStyle: "full" }).format(
                      availabilityHistoryDate,
                    )}
                  </Text>
                  {availabilityHistoryEntries.length ? (
                    <View style={styles.availabilityHistoryDetails}>
                      <Text style={styles.availabilityHistoryDetailsTitle}>
                        {isDayBlocked(availabilityHistoryDateKey)
                          ? "Dia inteiro bloqueado"
                          : "Horários bloqueados"}
                      </Text>
                      {availabilityHistoryEntries.map((block) => (
                        <View key={block.id} style={styles.availabilityHistoryEntry}>
                          <Text style={styles.availabilityHistoryEntryTime}>
                            {block.time ?? "Dia inteiro"}
                          </Text>
                          <Text style={styles.availabilityHistoryEntryReason}>
                            {block.reason.trim() || "Motivo não informado."}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.availabilityHistoryEmpty}>
                      Nenhum bloqueio registrado neste dia.
                    </Text>
                  )}
                </>
              ) : (
                <>
              <Text style={styles.inputLabel}>Selecione o dia</Text>
              <View style={styles.calendarHeader}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Mês anterior"
                  onPress={() =>
                    setAvailabilityMonth(
                      (current) =>
                        new Date(
                          current.getFullYear(),
                          current.getMonth() - 1,
                          1,
                        ),
                    )
                  }
                  style={styles.calendarNavButton}
                >
                  <Text style={styles.calendarNavText}>‹</Text>
                </Pressable>
                <Text style={styles.calendarMonthLabel}>
                  {new Intl.DateTimeFormat("pt-BR", {
                    month: "long",
                    year: "numeric",
                  }).format(availabilityMonth)}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Próximo mês"
                  onPress={() =>
                    setAvailabilityMonth(
                      (current) =>
                        new Date(
                          current.getFullYear(),
                          current.getMonth() + 1,
                          1,
                        ),
                    )
                  }
                  style={styles.calendarNavButton}
                >
                  <Text style={styles.calendarNavText}>›</Text>
                </Pressable>
              </View>
              <View style={styles.calendarGrid}>
                {weekdayInitials.map((weekday, index) => (
                  <View
                    key={`availability-weekday-${index}`}
                    style={styles.calendarDayCell}
                  >
                    <Text style={styles.calendarWeekday}>{weekday}</Text>
                  </View>
                ))}
                {getMonthDays(availabilityMonth).map((date, index) => {
                  if (!date)
                    return (
                      <View
                        key={`availability-empty-${index}`}
                        style={styles.calendarDayCell}
                      />
                    );
                  const dateKey = formatDateKey(date);
                  const blocked = isDayBlocked(dateKey);
                  const hasBlockedHours = availabilityBlocks.some(
                    (block) => block.date === dateKey && Boolean(block.time),
                  );
                  const selected = dateKey === formatDateKey(availabilityDate);
                  return (
                    <Pressable
                      key={dateKey}
                      accessibilityRole="button"
                      accessibilityLabel={`${new Intl.DateTimeFormat("pt-BR", { dateStyle: "full" }).format(date)}${blocked ? ", dia bloqueado" : hasBlockedHours ? ", possui horários bloqueados" : ""}`}
                      accessibilityState={{ selected }}
                      onPress={() => selectAvailabilityDate(date)}
                      style={[
                        styles.calendarDayCell,
                        styles.calendarDayButton,
                        dateKey === todayDateKey && styles.calendarToday,
                        (blocked || hasBlockedHours) &&
                          styles.calendarBlockedDay,
                        selected && styles.calendarSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.calendarDayText,
                          (blocked || hasBlockedHours) &&
                            styles.calendarBlockedText,
                          selected && styles.calendarSelectedText,
                        ]}
                      >
                        {date.getDate()}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.selectedBlockSummary}>
                <Text style={styles.selectedBlockDate}>{new Intl.DateTimeFormat("pt-BR", { dateStyle: "full" }).format(availabilityDate)}</Text>
                <Text style={styles.selectedBlockStatus}>{selectedAvailabilityDayBlock ? "Dia bloqueado" : "Dia livre"}</Text>
                {selectedAvailabilityDayBlock?.reason ? (
                  <Text style={styles.customerNoteText}>Motivo: {selectedAvailabilityDayBlock.reason}</Text>
                ) : null}
                {!selectedAvailabilityDayBlock && availabilityBlocks.some((block) => block.date === selectedAvailabilityDateKey && Boolean(block.time)) ? (
                  <Text style={styles.customerNoteText}>Este dia possui bloqueios antigos por horario; ao travar, eles serao substituidos pelo bloqueio do dia inteiro.</Text>
                ) : null}
              </View>

              {!selectedAvailabilityDayBlock ? (
                <>
                  <Text style={styles.inputLabel}>Motivo do bloqueio</Text>
                  <TextInput
                    value={availabilityReason}
                    onChangeText={setAvailabilityReason}
                    placeholder="Ex.: folga, manutenção ou compromisso"
                    placeholderTextColor={PetShopColors.brownMuted}
                    style={[styles.input, styles.multilineInput]}
                    multiline
                    maxLength={300}
                    textAlignVertical="top"
                  />
                </>
              ) : null}
              {formError ? (
                <Text accessibilityRole="alert" style={styles.formError}>
                  {formError}
                </Text>
              ) : null}
              <Pressable
                onPress={saveAvailabilityChanges}
                disabled={isSavingAvailability}
                style={[
                  styles.saveButton,
                  isSavingAvailability && styles.saveButtonDisabled,
                ]}
              >
                <Text style={styles.saveButtonText}>
                  {isSavingAvailability ? "Salvando..." : selectedAvailabilityDayBlock ? "Destravar este dia" : "Travar este dia"}
                </Text>
              </Pressable>
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}
