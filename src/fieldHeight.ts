/** Makes a text field as tall as its text, up to a third of the window. Measuring takes the field back to
 *  its smallest height for a moment; its surroundings keep their height meanwhile, else the conversation
 *  above grows for that moment and loses the place one scrolled to, with every key. */
export function fitHeight(field: HTMLTextAreaElement) {
  const around = field.parentElement;
  const before = around?.style.height ?? "";
  if (around) around.style.height = `${around.getBoundingClientRect().height}px`;
  field.style.height = "auto";
  field.style.height = `${Math.min(field.scrollHeight, window.innerHeight / 3)}px`;
  if (around) around.style.height = before;
}
