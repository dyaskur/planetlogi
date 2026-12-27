import type { CsvDownloadResult } from "@planetlogi/api-client";

export function triggerCsvDownload(result: CsvDownloadResult): void {
  const url = URL.createObjectURL(result.blob);
  const link = document.createElement("a");
  try {
    link.href = url;
    link.download = result.filename;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
