/** The main panel listens on 6767. The developer panel, which shares its data, listens on 3000. */
export const PORT = Number(process.env.PORT) || (process.env.NODE_ENV === "development" ? 3000 : 6767);

/** Whether this is the developer panel. Only there can servers be moved out of Docker, or into it. */
export const isDeveloperPanel = (): boolean => process.env.PANEL_TYPE === "dev";
