/**
 * Per-store contact form block for the Adobe Commerce Boilerplate (EDS) storefront.
 * Replaces: Smile_StoreLocator's Controller/Store/Contact + ContactPost.
 *
 * Reads the currently selected retailer from localStorage (set by the store-locator
 * block) so the form knows which store to contact. If no store is selected, it prompts
 * the shopper to pick one first rather than submitting against an unknown retailer.
 */

function getActionsBaseUrl() {
  return (
    (window.retailCompassConfig && window.retailCompassConfig.actionsBaseUrl) ||
    'https://<namespace>.adobeioruntime.net/api/v1/web/retail-compass'
  );
}

function getSelectedRetailer() {
  try {
    return JSON.parse(localStorage.getItem('retailCompass.selectedRetailerId') || 'null');
  } catch {
    return null;
  }
}

export default async function decorate(block) {
  block.innerHTML = '';
  block.classList.add('store-contact-form-block');

  const selected = getSelectedRetailer();

  if (!selected) {
    block.innerHTML = '<p class="store-contact-form-empty">Select a store on the Store Locator page first, then come back here to contact them.</p>';
    return;
  }

  const form = document.createElement('form');
  form.className = 'store-contact-form';
  form.innerHTML = `
    <h3>Contact ${selected.name}</h3>
    <label>Your name<input type="text" name="name" required /></label>
    <label>Your email<input type="email" name="email" required /></label>
    <label>Your phone (optional)<input type="tel" name="phone" /></label>
    <label>Message<textarea name="message" rows="4" required></textarea></label>
    <button type="submit">Send</button>
    <p class="store-contact-form-status"></p>
  `;
  block.appendChild(form);

  const status = form.querySelector('.store-contact-form-status');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    status.textContent = 'Sending...';
    try {
      const res = await fetch(`${getActionsBaseUrl()}/retailers-contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retailerId: selected.id, ...data }),
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Submission failed');
      status.textContent = 'Thanks! Your message has been sent.';
      form.reset();
    } catch (err) {
      status.textContent = err.message;
    }
  });
}
