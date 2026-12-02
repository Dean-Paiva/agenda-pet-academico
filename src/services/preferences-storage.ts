import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

const themePreferenceKey = "agenda-pet.theme-dark";

export async function readDarkModePreference() {
  if (Platform.OS === "web") {
    return globalThis.localStorage?.getItem(themePreferenceKey) ?? null;
  }
  return SecureStore.getItemAsync(themePreferenceKey);
}

export async function saveDarkModePreference(enabled: boolean) {
  const value = enabled ? "true" : "false";
  if (Platform.OS === "web") {
    globalThis.localStorage?.setItem(themePreferenceKey, value);
    return;
  }
  await SecureStore.setItemAsync(themePreferenceKey, value);
}
