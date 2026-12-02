/**
 * Store Pickup checkout customization for the Adobe Commerce Boilerplate (EDS)
 * storefront's checkout drop-in (@dropins/storefront-checkout).
 *
 * This is NOT a standalone drop-in — per Adobe's own "Buy online, pickup in store"
 * tutorial (experienceleague.adobe.com/developer/commerce/storefront/dropins/checkout/
 * tutorials/buy-online-pickup-in-store/), this logic gets spliced directly into your
 * project's blocks/commerce-checkout/commerce-checkout.js block file, where `checkoutApi`
 * is already in scope. Adobe also publishes a complete reference implementation at
 * blocks/commerce-checkout-bopis on the `demos` branch of the boilerplate repo — worth
 * diffing this file against that before shipping.
 *
 * What this replaces from the original Smile_StoreDelivery module:
 *   - SaveAddressPlugin: overwrote the checkout shipping address with the retailer's own
 *     address. Reproduced here via checkoutApi.setShippingAddress({ address }).
 *   - QuoteSubmit observer's first/last name + phone backfill: reproduced by merging the
 *     billing name/phone into the store address before calling setShippingAddress.
 *   - The (order -> retailer, pickup date) link that used to be real seller_id/
 *     pickup_date columns on quote/sales_order: reproduced by calling the
 *     orders-link-retailer action once the order is placed (see the bottom of this file
 *     for the important caveat about this).
 *
 * Exports are plain functions - wire them into commerce-checkout.js's existing render
 * flow rather than importing this file wholesale, since the exact shape of that block
 * varies by boilerplate version.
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

/**
 * Fetch full retailer details (address, region/regionId) for the selected store id.
 * The locator block only caches {id, name} in localStorage to keep it small.
 */
export async function fetchSelectedRetailerDetails() {
  const selected = getSelectedRetailer();
  if (!selected) return null;

  const res = await fetch(`${getActionsBaseUrl()}/retailers-get?id=${encodeURIComponent(selected.id)}`);
  if (!res.ok) return null;
  const { retailer } = await res.json();
  return retailer;
}

/**
 * Renders the "Pick up in store" option into the checkout UI and wires it to
 * checkoutApi.setShippingAddress, following Adobe's documented BOPIS pattern.
 *
 * @param {HTMLElement} container - where to render the pickup option UI
 * @param {object} checkoutApi - the checkout drop-in's API object, already in scope
 *                                inside commerce-checkout.js
 * @param {object} cartApi - the cart drop-in's API object (for billing name/phone fallback)
 */
export async function renderStorePickupOption(container, checkoutApi, cartApi) {
  const retailer = await fetchSelectedRetailerDetails();

  const wrapper = document.createElement('div');
  wrapper.className = 'store-pickup-option';

  if (!retailer) {
    wrapper.innerHTML = '<p>No store selected. <a href="/store-locator">Choose a pickup store</a> to enable in-store pickup.</p>';
    container.appendChild(wrapper);
    return;
  }

  wrapper.innerHTML = `
    <label class="store-pickup-radio">
      <input type="radio" name="delivery-method" value="pickup" />
      Pick up at ${retailer.name} — ${retailer.street}, ${retailer.city}
    </label>
    <label class="store-pickup-date-label" style="display:none">
      Pickup date
      <input type="date" class="store-pickup-date" min="${new Date().toISOString().slice(0, 10)}" />
    </label>
  `;
  container.appendChild(wrapper);

  const radio = wrapper.querySelector('input[type="radio"]');
  const dateLabel = wrapper.querySelector('.store-pickup-date-label');
  const dateInput = wrapper.querySelector('.store-pickup-date');

  radio.addEventListener('change', async () => {
    if (!radio.checked) return;
    dateLabel.style.display = 'block';

    // Billing name/phone fallback, same reasoning as the original QuoteSubmit observer:
    // the retailer's own address record has no firstname/lastname/telephone.
    const billing = (cartApi && (await cartApi.getBillingAddress?.())) || {};

    await checkoutApi.setShippingAddress({
      address: {
        firstname: billing.firstname || 'Store',
        lastname: billing.lastname || 'Pickup',
        telephone: billing.telephone || retailer.contactPhone || '',
        street: [retailer.street],
        city: retailer.city,
        region: retailer.region,
        // NOTE: verify the exact field name expected here (region_id vs regionId) against
        // your installed @dropins/storefront-checkout version's AddressInput shape.
        region_id: retailer.regionId,
        postcode: retailer.postcode,
        country_code: retailer.country,
        company: retailer.name,
      },
    });

    // Cart-level persistence of the selected store, so it survives into order placement
    // and a later admin/CS lookup - the decision made in this project's migration plan.
    // NOTE: confirm the exact mutation/field your Commerce GraphQL schema exposes for
    // custom cart attributes (this varies by Commerce version/extension); this is the
    // logical place to call it once confirmed.
    // e.g. await checkoutApi.fetchGraphQl(`mutation { setCartCustomAttribute(...) }`);
  });

  dateInput.addEventListener('change', () => {
    wrapper.dataset.pickupDate = dateInput.value;
  });
}

/**
 * Call once the order has actually been placed, to record the (order, retailer, pickup
 * date) link that used to be real seller_id/pickup_date columns on quote/sales_order.
 *
 * KNOWN TRADE-OFF (documented in the migration plan): this depends on the storefront
 * successfully calling this function after order placement. Wire it to whatever your
 * checkout drop-in's order-confirmation event/callback is - check the current
 * "Checkout > Events" reference for the exact event name, as this was not directly
 * confirmed at the time this was written. For a more robust guarantee, subscribe an
 * App Builder action to Adobe Commerce's native order-created event via Adobe I/O Events
 * instead, so the link is written server-side regardless of the frontend call.
 */
export async function linkOrderToRetailer(orderIncrementId) {
  const retailer = await fetchSelectedRetailerDetails();
  const wrapper = document.querySelector('.store-pickup-option');
  const pickupDate = wrapper?.dataset.pickupDate || null;
  if (!retailer || !orderIncrementId) return;

  await fetch(`${getActionsBaseUrl()}/orders-link-retailer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderIncrementId, retailerId: retailer.id, pickupDate }),
  }).catch(() => {
    // Non-fatal: the order itself already succeeded. Log for now; consider a retry
    // queue or the Adobe I/O Events approach above if this needs to be guaranteed.
    // eslint-disable-next-line no-console
    console.warn('Retail Compass: failed to link order to retailer/pickup date');
  });
}
