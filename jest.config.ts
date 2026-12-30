import type { Config } from "@jest/types";
const config: Config.InitialOptions = {
  verbose: true,
  modulePathIgnorePatterns: ["<rootDir>/dist/"],
  transform: {
    "^.+\\.tsx?$": "ts-jest",
  },
};
export default config;
