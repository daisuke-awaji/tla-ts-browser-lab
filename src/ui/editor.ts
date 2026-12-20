// A textarea with line numbers. Tab indents, and Ctrl/⌘+Enter runs the check.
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
    if (event.key === "Tab" && !event.shiftKey && !isTabReleased) {
      event.preventDefault();
      const { selectionStart, selectionEnd, value } = textarea;
      textarea.value = `${value.slice(0, selectionStart)}  ${value.slice(selectionEnd)}`;
      textarea.selectionStart = textarea.selectionEnd = selectionStart + 2;
      textarea.dispatchEvent(new Event("input"));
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
  };
};
