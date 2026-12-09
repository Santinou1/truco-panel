const databases = {
  "verify-flash-admin": "pulperia_panel_browser_flash_test",
  "verify-flash-availability": "pulperia_panel_browser_flash_test",
  "verify-flash-history": "pulperia_panel_browser_flash_history_test",
};

// Resolve the fixture before opening PostgreSQL or starting any server.
export function configurePanelBrowserMode(mode, env) {
  const database = Object.hasOwn(databases,mode) ? databases[mode] : undefined;
  if (!database) return;
  if (env.PANEL_BROWSER_DATABASE_NAME && env.PANEL_BROWSER_DATABASE_NAME !== database)
    throw Error(`${mode} requiere PANEL_BROWSER_DATABASE_NAME=${database}`);
  env.PANEL_FLASH_BROWSER_TEST = "1";
  env.PANEL_BROWSER_DATABASE_NAME = database;
  if (mode === "verify-flash-history") env.PANEL_FLASH_HISTORY_BROWSER_TEST = "1";
  else delete env.PANEL_FLASH_HISTORY_BROWSER_TEST;
}
