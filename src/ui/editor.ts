// A textarea with line numbers. Tab indents, Ctrl/⌘+Enter runs the check, and on phones a row of
// symbol keys above the keyboard types the characters that are hard to reach there.
const INDENT = "  ";

export const createEditor = (textarea: HTMLTextAreaElement, gutter: HTMLElement, onRun: () => void) => {
  const renderGutter = () => {
    const count = textarea.value.split("\n").length;
    gutter.textContent = Array.from({ length: count }, (_, index) => index + 1).join("\n");
    gutter.scrollTop = textarea.scrollTop;
  };
  textarea.addEventListener("input", renderGutter);
  textarea.addEventListener("scroll", () => {
    gutter.scrollTop = textarea.scrollTop;
  });

  /** Types text at the caret through the browser, so undo still works; `caret` counts back from the end. */
  const insert = (text: string, caretFromEnd = 0) => {
    textarea.focus();
    const start = textarea.selectionStart;
    // execCommand keeps the native undo history; it is deprecated but still the only way to do that.
    const isTyped = document.execCommand?.("insertText", false, text) ?? false;
    if (!isTyped) {
      textarea.setRangeText(text, start, textarea.selectionEnd, "end");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const caret = start + text.length - caretFromEnd;
    textarea.setSelectionRange(caret, caret);
  };

  /** Removes one indent from the start of the caret's line. */
  const outdent = () => {
    textarea.focus();
    const { value, selectionStart } = textarea;
    const lineStart = value.lastIndexOf("\n", selectionStart - 1) + 1;
    const spaces = /^ {1,2}/.exec(value.slice(lineStart))?.[0].length ?? 0;
    if (spaces === 0) return;
    textarea.setSelectionRange(lineStart, lineStart + spaces);
    if (!(document.execCommand?.("delete") ?? false)) {
      textarea.setRangeText("", lineStart, lineStart + spaces, "start");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const caret = Math.max(lineStart, selectionStart - spaces);
    textarea.setSelectionRange(caret, caret);
  };

  // After Esc, Tab moves focus out of the editor instead of indenting, so the keyboard never gets stuck.
  let isTabReleased = false;
  textarea.addEventListener("blur", () => {
    isTabReleased = false;
  });
  textarea.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      isTabReleased = true;
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      onRun();
      return;
    }
    if (event.key === "Tab" && !isTabReleased) {
      event.preventDefault();
      if (event.shiftKey) outdent();
      else insert(INDENT);
    }
  });
  return {
    get value() {
      return textarea.value;
    },
    set value(text: string) {
      textarea.value = text;
      textarea.scrollTop = 0;
      renderGutter();
    },
    insert,
    outdent,
    indent: () => insert(INDENT),
    undo: () => {
      textarea.focus();
      document.execCommand?.("undo");
    },
    redo: () => {
      textarea.focus();
      document.execCommand?.("redo");
    },
    /** Puts the caret at the start of a line and scrolls it into view. */
    goToLine: (line: number) => {
      const lines = textarea.value.split("\n");
      const offset = lines.slice(0, Math.max(0, line - 1)).reduce((sum, text) => sum + text.length + 1, 0);
      textarea.setSelectionRange(offset, offset);
      const lineHeight = parseFloat(getComputedStyle(textarea).lineHeight) || 20;
      textarea.scrollTop = Math.max(0, (line - 3) * lineHeight);
      gutter.scrollTop = textarea.scrollTop;
    },
  };
};

export type Editor = ReturnType<typeof createEditor>;
