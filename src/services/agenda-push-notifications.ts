import Constants from "expo-constants";
import { Platform } from "react-native";
import { registerPushDevice } from "@/services/api";

let configured = false;

export async function setupAgendaPushNotifications(
  onReceived: () => void,
  onResponse: () => void,
) {
  if (Platform.OS === "web") return () => undefined;
  const Notifications = await import("expo-notifications");

  if (!configured) {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });
    configured = true;
  }

  if (Platform.OS === "android") {
    try {
      await Notifications.setNotificationChannelAsync("agenda-updates", {
      name: "Atualizações da agenda",
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 180, 100, 180],
      lightColor: "#FFD94B",
      });
    } catch {
      // Keep listeners active if channel setup is restricted by the device.
    }
  }

  const receivedSubscription = Notifications.addNotificationReceivedListener(() => onReceived());
  const responseSubscription = Notifications.addNotificationResponseReceivedListener(() => onResponse());
  if (Notifications.getLastNotificationResponse()) onResponse();

  void (async () => {
    try {
      const permission = await Notifications.getPermissionsAsync();
      const granted = permission.granted || (await Notifications.requestPermissionsAsync()).granted;
      if (!granted) return;
      const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
      if (!projectId) return;
      const token = await Notifications.getExpoPushTokenAsync({ projectId });
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          await registerPushDevice({
            expoPushToken: token.data,
            platform: Platform.OS === "ios" ? "ios" : "android",
          });
          return;
        } catch {
          if (attempt === 3) return;
          await new Promise((resolve) => setTimeout(resolve, 1_000 * (attempt + 1)));
        }
      }
    } catch {
      // Notification setup should not interrupt agenda use when permissions or push credentials are unavailable.
    }
  })();

  return () => {
    receivedSubscription.remove();
    responseSubscription.remove();
  };
}
