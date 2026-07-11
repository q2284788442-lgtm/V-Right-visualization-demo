import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "指数V反形态演示",
  description: "上证指数、中证1000与创业板指分钟级V反/反V历史形态展示",
  other: { "codex-preview": "development" },
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
