export const byId = (id) => document.getElementById(id);

export function node(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text !== undefined) item.textContent = text;
  return item;
}

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  use.setAttribute('href', './icons.svg#' + name);
  svg.classList.add('icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.65');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.append(use);
  return svg;
}

export function iconButton(name, label, onClick) {
  const button = node('button', 'icon-button');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.title = label;
  button.append(icon(name));
  button.addEventListener('click', onClick);
  return button;
}

export function pressed(id, on) {
  byId(id).setAttribute('aria-pressed', String(on));
}

byId('title-cancel').addEventListener('click', () => byId('title-dialog').close('cancel'));

export function askName(label, value = '') {
  const dialog = byId('title-dialog');
  if (dialog.open) return Promise.resolve(null);
  const input = byId('title-input');
  byId('dialog-title').textContent = label;
  input.value = value;
  dialog.returnValue = 'cancel';
  dialog.showModal();
  input.select();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'confirm' ? input.value.trim() : null);
    }, { once: true });
  });
}
