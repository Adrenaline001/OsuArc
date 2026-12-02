import { app, BrowserWindow, dialog, shell } from "electron";
import axios from "axios";
import fs from "fs";
import path from "path";
import type { E } from "./main";

export interface SaveImageResult {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  message?: string;
}

const safeFileName = (name: string) => {
  const base = path.basename(name || "image.jpg");
  return base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().slice(0, 120) || "image.jpg";
};

/** Ask the user where to save an image, download it there, then reveal the file. */
export const handleSaveImage = async (event: E, url: string, suggestedName: string, fallbackUrl?: string): Promise<SaveImageResult> => {
  const validUrl = (u?: string) => !!u && /^https?:\/\//i.test(u);
  if (!validUrl(url)) {
    return { ok: false, message: "Invalid image URL" };
  }

  const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  const result = await dialog.showSaveDialog(win, {
    title: "Save image",
    defaultPath: path.join(app.getPath("pictures"), safeFileName(suggestedName)),
    filters: [
      { name: "Images", extensions: ["jpg", "jpeg", "png", "webp"] },
      { name: "All files", extensions: ["*"] },
    ],
  });

  if (result.canceled || !result.filePath) return { ok: false, canceled: true };

  try {
    const options = {
      responseType: "arraybuffer" as const,
      timeout: 20000,
      headers: { "User-Agent": "osuarc/1.3.0" },
    };
    let res;
    try {
      res = await axios.get<ArrayBuffer>(url, options);
    } catch (primaryError) {
      if (!validUrl(fallbackUrl)) throw primaryError;
      res = await axios.get<ArrayBuffer>(fallbackUrl!, options);
    }
    const buffer = Buffer.from(res.data);
    if (!buffer.length) return { ok: false, message: "The image was empty" };
    await fs.promises.writeFile(result.filePath, buffer);
    shell.showItemInFolder(result.filePath);
    return { ok: true, path: result.filePath };
  } catch (err: any) {
    return { ok: false, message: err?.message || "Could not save the image" };
  }
};

