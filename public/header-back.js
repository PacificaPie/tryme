// Use a real link when there is a safe return URL, a button for in-app history.
export function headerBack(href) {
  const control = document.createElement(href ? 'a' : 'button');
  if (href) control.href = href;
  else control.type = 'button';
  control.className = 'pc-return';
  control.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12H4m7-7-7 7 7 7"/></svg>';
  return control;
}
