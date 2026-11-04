// While one of the island's own Windows dialogs is open (Tray's "Add files…"), the island loses
// focus to it. That isn't "you clicked elsewhere", so the island stays open on the same page.
let open = 0;

/** Runs `show` (which opens a dialog) and keeps the island open until it's done. */
export async function whileDialog<T>(show: () => Promise<T>): Promise<T> {
  open++;
  try {
    return await show();
  } finally {
    open--;
  }
}

export const dialogOpen = () => open > 0;
