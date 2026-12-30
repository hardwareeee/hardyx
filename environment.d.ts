declare global {
  namespace NodeJS {
    interface ProcessEnv {
      TOKEN: string;
      CLIENT_ID: string;
      GUILD_ID: string;
      OWNER: string;
      NODE_ENV: "development" | "production";
      MONGODB_TOKEN: string;
    }
  }
}

export {};
