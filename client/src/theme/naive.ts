import type { GlobalThemeOverrides } from "naive-ui";
import { colors, fonts } from "./tokens";

export const themeOverrides: GlobalThemeOverrides = {
  common: {
    fontFamily: fonts.ui,
    fontFamilyMono: fonts.mono,
    fontWeightStrong: "600",
    borderRadius: "8px",
    borderRadiusSmall: "6px",

    primaryColor: colors.primary,
    primaryColorHover: colors.primaryHover,
    primaryColorPressed: colors.primaryPressed,
    primaryColorSuppl: colors.primaryHover,

    infoColor: colors.info,
    infoColorHover: "#355E9E",
    infoColorPressed: "#223F6B",
    infoColorSuppl: "#355E9E",

    successColor: colors.ok,
    successColorHover: "#279448",
    successColorPressed: "#18622E",
    successColorSuppl: "#279448",

    warningColor: "#8E1240",
    warningColorHover: "#A3164C",
    warningColorPressed: "#6E0E32",
    warningColorSuppl: "#A3164C",

    errorColor: colors.error,
    errorColorHover: colors.errorHover,
    errorColorPressed: "#6A0729",
    errorColorSuppl: colors.errorHover,

    textColorBase: colors.ink,
    textColor1: colors.ink,
    textColor2: colors.ink,
    textColor3: colors.ink2,
    placeholderColor: colors.ink3,
    iconColor: colors.ink2,

    bodyColor: colors.paper,
    cardColor: colors.surface,
    modalColor: colors.surface,
    popoverColor: colors.surface,
    tableColor: colors.surface,
    inputColor: colors.surface,
    actionColor: colors.paper,
    hoverColor: "rgba(14,47,49,.06)",
    pressedColor: "rgba(14,47,49,.10)",

    borderColor: colors.lineStrong,
    dividerColor: colors.line,
    tableHeaderColor: colors.paper,
  },
  Button: {
    heightMedium: "36px",
    heightLarge: "40px",
    borderRadiusMedium: "8px",
    borderRadiusLarge: "9px",
    fontWeight: "500",
    textColor: colors.ink,
    border: `1px solid ${colors.lineStrong}`,
  },
  Card: {
    borderRadius: "14px",
    borderColor: colors.line,
    titleFontWeight: "700",
  },
  Tag: {
    borderRadius: "15px",
  },
  Input: {
    borderRadius: "8px",
    border: `1px solid ${colors.lineStrong}`,
  },
  Tabs: {
    tabTextColorActiveLine: colors.ink,
    barColor: colors.primary,
  },
  Checkbox: {
    colorChecked: colors.primary,
  },
  Breadcrumb: {
    itemTextColor: "rgba(243,247,246,.7)",
    itemTextColorHover: colors.paper,
    itemTextColorActive: colors.paper,
    separatorColor: "rgba(243,247,246,.5)",
  },
};
