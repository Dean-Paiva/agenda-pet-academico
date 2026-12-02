import "@/global.css";

import { useCallback, useEffect, useState } from "react";
import { Platform } from "react-native";

import HomeScreen from "@/screens/HomeScreen";
import { isDarkModeEnabled, setDarkMode } from "@/constants/pet-shop-theme";
import { readDarkModePreference, saveDarkModePreference } from "@/services/preferences-storage";

export default function IndexScreen() {
  const [darkMode, setDarkModeState] = useState(isDarkModeEnabled);

  useEffect(() => {
    let isMounted = true;
    void readDarkModePreference().then((preference) => {
      if (!isMounted || preference === null) return;
      const enabled = preference === "true";
      setDarkMode(enabled);
      setDarkModeState(enabled);
    }).catch(() => undefined);
    return () => { isMounted = false; };
  }, []);

  useEffect(() => {
    if (Platform.OS === "web") {
      document.documentElement.dataset.theme = darkMode ? "dark" : "light";
    }
  }, [darkMode]);

  const handleToggleTheme = useCallback(() => {
    setDarkModeState((current) => {
      const next = !current;
      setDarkMode(next);
      void saveDarkModePreference(next).catch(() => undefined);
      return next;
    });
  }, []);

  return <HomeScreen darkMode={darkMode} onToggleTheme={handleToggleTheme} />;
}
