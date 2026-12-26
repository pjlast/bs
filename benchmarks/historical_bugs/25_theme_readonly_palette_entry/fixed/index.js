class Theme {
  constructor() {
    /** @readonly */
    this.primary = "#0055ff";
  }
}

const theme = new Theme();
const override = { primary: "#ff0000", fallback: theme.primary };
if (override.fallback !== "#0055ff") process.exit(2);
