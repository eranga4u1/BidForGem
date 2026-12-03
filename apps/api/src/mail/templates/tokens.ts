/** Design values shared by the inline styles in every transactional email. */
export const T = {
  color: {
    brand: "#141D3A",
    brandMark: "#B6DCFF",
    brandMarkSurface: "#263557",
    accent: "#4338CA",
    accentText: "#FFFFFF",
    accentSoft: "#EEF2FF",
    successSoft: "#ECFDF5",
    ink: "#0F172A",
    body: "#334155",
    muted: "#475569",
    border: "#DCE4F0",
    surface: "#FFFFFF",
    panel: "#F5F7FC",
    canvas: "#ECF1F8",
  },
  dark: {
    canvas: "#0B1020",
    muted: "#BAC5D8",
  },
  font: {
    // Interpolated inside double-quoted HTML attributes.
    stack: "Arial, Helvetica, sans-serif",
    sizeBody: 16,
    sizeH1: 30,
    sizeH2: 20,
    sizeSmall: 13,
    lineHeight: 1.5,
  },
  /** Spacing scale in px. */
  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 },
  radius: { sm: 8, md: 12, lg: 16 },
  layout: { maxWidth: 584, contentPadding: 32 },
} as const;
