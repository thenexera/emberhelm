// How PM2 runs the panel. What belongs to this machine, such as whether servers run in Docker, is in .env.
module.exports = {
  apps: [
    {
      name: "emberhelm",
      script: "dist/server.cjs",
      kill_timeout: 5000,
      treekill: false, // the panel itself tells its servers to stop, and they save while the next panel starts
      max_memory_restart: "1G",
      env: {
        NODE_ENV: "production",
        PANEL_TYPE: "main",
        PORT: 6767,
      },
    },
    {
      name: "emberhelm-dev",
      script: "npm",
      args: "run dev",
      kill_timeout: 65000, // PM2 tells the servers of this panel to stop, and waits until they have saved
      max_memory_restart: "2G",
      env: {
        NODE_ENV: "development",
        PANEL_TYPE: "dev",
        PORT: 3000,
      },
    },
  ],
};
