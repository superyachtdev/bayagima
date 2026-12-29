/**
 * On a phone the booking form is below the calendar, so this moves the page down to it once both
 * dates are chosen. On a wide screen they are side by side and nothing moves.
 */
export function bringUp(slip: HTMLElement | null) {
  const calendar = slip?.previousElementSibling;
  if (!slip || !calendar) return;
  if (slip.getBoundingClientRect().top < calendar.getBoundingClientRect().bottom) return;
  (slip.querySelector("form") ?? slip).scrollIntoView();
}
