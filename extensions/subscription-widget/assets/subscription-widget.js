class SubscriptionPurchaseOptions extends HTMLElement {
  connectedCallback() {
    this.addEventListener("change", this.handleChange);
    this.addEventListener("click", this.handleClick);
    this.captureProductPrices();
    this.updateDisplayedPrice();
    this.syncSellingPlan();
  }

  disconnectedCallback() {
    this.removeEventListener("change", this.handleChange);
    this.removeEventListener("click", this.handleClick);
    this.boundForm?.removeEventListener("submit", this.handleSubmit, true);
    this.boundForm?.querySelector("[data-subscription-widget-field]")?.remove();
  }

  handleClick = (event) => {
    const pill = event.target.closest("[data-plan-choice]");
    if (!pill || !this.contains(pill)) return;

    this.querySelectorAll("[data-plan-choice]").forEach((choice) => {
      choice.setAttribute("aria-pressed", String(choice === pill));
    });
    const planSelector = this.querySelector("[data-plan-selector]");
    if (planSelector) planSelector.value = pill.dataset.planId;

    this.updateDisplayedPrice();
    this.syncSellingPlan();
  };

  handleChange = () => {
    this.updateDisplayedPrice();
    this.syncSellingPlan();
  };

  getProductPriceContainer() {
    const section = this.closest(".shopify-section");
    const sectionId = section?.querySelector("product-info")?.dataset.section;
    if (!sectionId) return null;

    return [...section.querySelectorAll('[id^="price-"]')].find(
      (price) => price.id === `price-${sectionId}`,
    );
  }

  captureProductPrices() {
    this.productPriceElements = [
      ...(this.getProductPriceContainer()?.querySelectorAll(
        ".price__regular .price-item--regular, .price__sale .price-item--sale",
      ) || []),
    ];
    this.productPriceElements.forEach((element) => {
      if (!element.hasAttribute("data-subscription-original-price")) {
        element.dataset.subscriptionOriginalPrice = element.textContent.trim();
      }
    });
  }

  updateProductPrice(subscriptionPrice) {
    this.captureProductPrices();
    this.productPriceElements.forEach((element) => {
      element.textContent =
        subscriptionPrice || element.dataset.subscriptionOriginalPrice;
    });
  }

  updateDisplayedPrice() {
    const price = this.querySelector("[data-purchase-price]");
    const priceLabel = price?.querySelector("[data-price-label]");
    const priceValue = price?.querySelector("[data-price-value]");
    if (!price || !priceLabel || !priceValue) return;

    const purchaseType = this.querySelector(
      "[data-purchase-type]:checked",
    )?.value;
    const selectedPlan = this.querySelector(
      '[data-plan-choice][aria-pressed="true"]',
    );
    const isSubscription = purchaseType === "subscription";
    const amount = isSubscription
      ? selectedPlan?.dataset.price
      : price.dataset.oneTimePrice;

    priceLabel.textContent = isSubscription
      ? `${price.dataset.subscriptionLabel}: `
      : `${price.dataset.oneTimeLabel}: `;
    priceValue.textContent = amount || "";
    price.hidden = !amount;
    price.classList.remove("subscription-widget__price--updated");
    void price.offsetWidth;
    price.classList.add("subscription-widget__price--updated");
    this.updateProductPrice(isSubscription ? amount : "");
  }

  handleSubmit = () => {
    this.syncSellingPlan();
  };

  getProductForm() {
    const section = this.closest(".shopify-section");
    return (
      section?.querySelector(
        'product-form form[data-type="add-to-cart-form"][action*="/cart/add"]',
      ) ||
      document.querySelector(
        'product-form form[data-type="add-to-cart-form"][action*="/cart/add"]',
      )
    );
  }

  syncSellingPlan() {
    const form = this.getProductForm();
    const status = this.querySelector("[data-widget-status]");
    const purchaseType = this.querySelector(
      "[data-purchase-type]:checked",
    )?.value;
    const details = this.querySelector("[data-subscription-details]");
    if (details) details.hidden = purchaseType !== "subscription";

    if (!form) {
      if (status) {
        status.textContent =
          "Add this app block to a product section that contains the product form.";
      }
      return;
    }

    if (this.boundForm !== form) {
      this.boundForm?.removeEventListener("submit", this.handleSubmit, true);
      form.addEventListener("submit", this.handleSubmit, true);
      this.boundForm = form;
    }

    if (status) status.textContent = "";
    const selectedPlan = this.querySelector("[data-plan-selector]")?.value;
    let planField = form.querySelector(
      'input[name="selling_plan"], select[name="selling_plan"]',
    );

    if (purchaseType === "subscription" && selectedPlan) {
      if (!planField) {
        planField = document.createElement("input");
        planField.type = "hidden";
        planField.name = "selling_plan";
        planField.dataset.subscriptionWidgetField = "true";
        form.append(planField);
      }
      planField.value = selectedPlan;
    } else if (planField) {
      planField.value = "";
    }

    planField?.dispatchEvent(new Event("input", { bubbles: true }));
    planField?.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

if (!customElements.get("subscription-purchase-options")) {
  customElements.define(
    "subscription-purchase-options",
    SubscriptionPurchaseOptions,
  );
}
