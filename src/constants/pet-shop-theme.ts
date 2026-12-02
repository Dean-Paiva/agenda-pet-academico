const lightColors = {
  background: "#FFFCF3",
  surface: "#FFFFFF",
  warmSurface: "#FFF9E6",
  text: "#4E342E",
  textMuted: "#806B63",
  brown: "#4E342E",
  brownMuted: "#806B63",
  brownSoft: "#E9DDD7",
  yellow: "#FFD94B",
  yellowSoft: "#FFF0AD",
  yellowPale: "#FFF8D6",
  border: "#E9DDD7",
  softBackground: "#FFF4C7",
  danger: "#A64235",
  dangerSoft: "#F5E2DE",
  petAccent: "#8A5A00",
} as const;

const darkColors = {
  background: "#171411",
  surface: "#211D19",
  warmSurface: "#2A241D",
  text: "#F6EBD8",
  textMuted: "#B5A696",
  brown: "#F6EBD8",
  brownMuted: "#AD9B87",
  brownSoft: "#453A30",
  yellow: "#FFD94B",
  yellowSoft: "#58491D",
  yellowPale: "#E9D79A",
  border: "#3D352D",
  softBackground: "#272218",
  danger: "#E58A7C",
  dangerSoft: "#452A26",
  petAccent: "#FFD94B",
} as const;

type ThemeColors = typeof lightColors;
let darkModeEnabled = true;

export function setDarkMode(enabled: boolean) {
  darkModeEnabled = enabled;
}

export function isDarkModeEnabled() {
  return darkModeEnabled;
}

export const PetShopColors: ThemeColors = new Proxy(lightColors, {
  get(_target, property: keyof ThemeColors) {
    const activeColors = darkModeEnabled ? darkColors : lightColors;
    return activeColors[property];
  },
});
