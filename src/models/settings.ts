export type OsuClientMode = "stable" | "lazer";

export type SettingType = {
  darkMode: (value: boolean) => Promise<void>
  maxConcurrentDownloads: (value: number) => Promise<void>
  altPath: (value: string) => Promise<number>
  altPathEnabled: (value: boolean) => Promise<number>
  path: (value: string) => Promise<[boolean, number, string]>
  temp: (value: boolean) => Promise<void>
  tempPath: (value: string) => Promise<void>
  autoTemp: (value: boolean) => Promise<void>
  osuApiKey: (value: string) => Promise<void>
  osuUsername: (value: string) => Promise<void>
  osuClientMode: (value: OsuClientMode) => Promise<[boolean, number, string]>
  stablePath: (value: string) => Promise<[boolean, number, string]>
  lazerPath: (value: string) => Promise<[boolean, number, string]>
}
