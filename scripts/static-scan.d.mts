export interface Finding {
  file: string;
  line: number;
  rule: string;
  message: string;
  text: string;
}
export declare const RULES: { id: string; re: RegExp; message: string; allowIn?: string[]; exempt?: { in: string; re: RegExp } }[];
export declare function scan(root: string): Finding[];
