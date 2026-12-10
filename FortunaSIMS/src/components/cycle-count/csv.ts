const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? "" : String(value);
  const guard = typeof value !== "number" && text !== "-" && /^[=+\-@\t\r]/.test(text);
  const safe = guard ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

export const downloadCsv = (baseName: string, header: string[], rows: unknown[][]) => {
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(","));
  const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${baseName}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
};
