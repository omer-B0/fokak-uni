// COPY THE OWNER HAS NOT WRITTEN YET.
//
// Every customer-facing string on the account pages is the owner's, in English and Arabic
// (docs/accounts-foundation-plan.md §6). None of it has been supplied, so what ships is a plain,
// readable stand-in that lets the pages work end to end — the owner's instruction on 2026-09-25 was
// explicitly to write clear placeholders rather than block on wording.
//
// THE POINT OF THIS LIST is that "placeholder" does not quietly become "the copy". It is:
//   · the single place to look when the real words arrive — replace the values in en.json/ar.json,
//     delete the key from here, and the pages need no other change;
//   · pinned by a test, so a key cannot be added to the account pages without landing here too;
//   · the thing to check before launch — `docs/open-items.md` names it.
//
// NOT placeholders, and deliberately absent from this list: catalog.hero.* (owner-approved copy
// option 1), catalog.subtitle, and everything already pinned in approvedCopy.test.ts.
export const PLACEHOLDER_COPY_KEYS = [
  'account.title',
  'account.navLabel',
  'account.signedInAs',
  'account.signOut',
  'account.signedOutBody',
  'account.signIn.title',
  'account.signIn.intro',
  'account.signIn.phoneLabel',
  'account.signIn.phoneHint',
  'account.signIn.sendCode',
  'account.signIn.guestNote',
  'account.code.title',
  'account.code.sentTo',
  'account.code.label',
  'account.code.submit',
  'account.code.resend',
  'account.code.resendIn',
  'account.code.changeNumber',
  'account.errors.tooMany',
  // Owner, 2026-10-05: three distinct send failures (+ provider down); the wording, both languages, is mine.
  'account.errors.sendNetwork',
  'account.errors.sendRefused',
  'account.errors.sendMisconfigured',
  'account.errors.sendUnavailable',
  'account.errors.signInFailed',
  'account.errors.codeFormat',
  'account.errors.codeWrong',
  'account.errors.codeAttempts',
  'account.orders.title',
  'account.orders.empty',
  'account.orders.error',
  'account.addresses.title',
  'account.addresses.add',
  'account.addresses.empty',
  'account.addresses.error',
  'account.addresses.labelField',
  'account.addresses.save',
  'account.addresses.default',
  'account.addresses.makeDefault',
  'account.addresses.remove',
  'account.addresses.removeTitle',
  'account.addresses.errors.addressRequired',
  'account.addresses.errors.governorateRequired',
  'account.addresses.errors.saveFailed',
  'account.addresses.errors.deleteFailed',
  'account.team.title',
  'account.team.none',
  'onboarding.greeting',
  'onboarding.body',
  'onboarding.cta',
  'onboarding.dismiss',
  'catalog.drinks.note',
  // The /links page's line under the title (2026-10-19): what the page is, whether the visitor scanned a box or was
  // sent the link. Mine, for the owner to approve.
  'links.intro',
  // The heading over the product page's "more from this section" row (2026-09-29): written by Claude, not the owner.
  'product.moreFrom',
  'checkout.savedAddressUse',
  'checkout.savedAddressFilled',
  // Build a Box while no box is priced (2026-09-28): the page's stand-in, and the cart's line error.
  'boxBuilder.unavailable',
  'checkout.staleLineErrors.boxNotPriced',
  'checkout.staleLineErrors.notForSale',
  // Build a Box prices (2026-09-28): the running total, the saving on a size, a surcharge's spoken label.
  'boxBuilder.runningTotal',
  'boxBuilder.saving',
  'boxBuilder.surchargeLabel',
  // The landing carousel (2026-11-26): its region name and the two buttons' spoken labels — written for Phase 2, EN+AR.
  // The landing grid's "Choose size" button and the category selector's spoken name (2026-11-27), EN+AR.
  'catalog.chooseSize',
  'catalog.selector.label',
  // Checkout before a delivery zone is known (2026-09-28).
  'checkout.shippingPending',
  'checkout.errors.instapayUnavailable',
  'checkout.totalBeforeShipping',
  // The delivery-pin map (maps stage 1, 2026-11-28), EN+AR — written for the feature, for Omar to approve.
  'maps.pinTitle',
  'maps.pinHelp',
  'maps.optional',
  'maps.addPin',
  'maps.noPin',
  'maps.openMap',
  'maps.dialogTitle',
  'maps.tapToPlace',
  'maps.save',
  'maps.remove',
  'maps.saveFailed',
  'maps.unavailable',
  // The map's load timeout and the disabled-Save explanations (2026-12-01) — the Arabic is mine, not Omar's.
  'maps.retry',
  'maps.saveHintLoading',
  'maps.saveHintNoPin',
  'maps.saveHintUnavailable',
  // Choose sauce, the free-cups note and the paid extra sauces (2026-12-01) — EN mine; the Arabic is mine, for Omar to correct.
  'catalog.chooseSauce',
  'product.freeSaucesNote',
  'product.extraSauce.heading',
  'product.extraSauce.note',
  'product.extraSauce.add',
  'product.extraSauce.inCart',
  'product.extraSauce.limit',
  'checkout.staleLineErrors.sauceLimit',
  'maps.unavailableHint',
  // Track Order when the ORDER NUMBER is typed (owner, 2026-12-02) — EN mine; the Arabic is mine, for the owner to check.
  'orderStatus.track.fieldHint',
  // Track Order asks for the LINK only (owner, 2026-12-08) — EN mine; the Arabic is mine, for the owner to check.
  'orderStatus.track.fieldLabel',
  'orderStatus.track.fieldPlaceholder',
  'orderStatus.errors.trackingRequired',
  'orderStatus.errors.orderNumberEntered',
  'orderStatus.errors.orderNumberAction',
  'orderStatus.errors.orderNumberActionNoLink',
  'orderStatus.track.whatsappMessage',
  // The card's quantity stepper (owner, 2026-12-02) — EN mine; the Arabic is mine, for the owner to check.
  'cart.inCart',
  'cart.increase',
  'cart.decrease',
  // The box upsell in the cart (owner, 2026-12-02) — EN mine; the Arabic is mine, for the owner to check.
  'catalog.ringHint',
  'cart.boxUpsell.title',
  'cart.boxUpsell.body',
  'cart.boxUpsell.action',
  'boxBuilder.fromCart',
] as const;
