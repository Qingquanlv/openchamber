export interface DesignThemePreset {
  id: string;
  name: string;
  category: string;
  description: string;
  tokens: { [token: string]: string };
  designMd: string;
}
