import { useEffect, useState } from "react";
import { useFetcher, useLoaderData } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import styles from "./app._index.module.css";
import {
  parseSettings,
  publishWidgetSettings,
  readStoredSettings,
  syncSubscriptionSettings,
} from "../subscription.server";

function getSubscriptionSettingsStore() {
  if (!prisma.subscriptionSettings) {
    throw new Error(
      "The generated Prisma client is out of date. Stop the app and run npm run setup before restarting it.",
    );
  }
  return prisma.subscriptionSettings;
}

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const row = await getSubscriptionSettingsStore().findUnique({
    where: { shop: session.shop },
  });

  return { settings: readStoredSettings(row) };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  let settings;

  try {
    settings = parseSettings(formData.get("settings"));
    const settingsStore = getSubscriptionSettingsStore();
    const previousRow = await settingsStore.findUnique({
      where: { shop: session.shop },
    });
    const {
      groupsByProduct,
      groupIdsByProduct,
      previousSettings,
    } = await syncSubscriptionSettings(
      admin,
      previousRow,
      settings,
    );
    const storedSettings = { ...settings, groupIdsByProduct };
    const primaryGroupId = Object.values(groupIdsByProduct)[0] ?? null;

    await settingsStore.upsert({
      where: { shop: session.shop },
      create: {
        shop: session.shop,
        settings: JSON.stringify(storedSettings),
        sellingPlanGroupId: primaryGroupId,
      },
      update: {
        settings: JSON.stringify(storedSettings),
        sellingPlanGroupId: primaryGroupId,
      },
    });

    await publishWidgetSettings(
      admin,
      groupsByProduct,
      previousSettings,
      settings,
    );

    return { success: true };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "The settings could not be saved. Please try again.",
    };
  }
};

// eslint-disable-next-line react/prop-types
function Field({ label, value, onChange, type = "text", min, max }) {
  return (
    <label className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      <input
        type={type}
        value={value}
        min={min}
        max={max}
        onChange={(event) => onChange(event.target.value)}
        className={`${styles.input} ${type === "color" ? styles.colorInput : ""}`}
      />
    </label>
  );
}

export default function Index() {
  const { settings: loadedSettings } = useLoaderData();
  const [settings, setSettings] = useState(loadedSettings);
  const [pickerError, setPickerError] = useState("");
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const isSaving = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.data?.success)
      shopify.toast.show("Subscription settings saved");
  }, [fetcher.data, shopify]);

  const updateSetting = (key, value) => {
    setSettings((current) => ({ ...current, [key]: value }));
  };

  const updateProductPlan = (productId, index, key, value) => {
    setSettings((current) => ({
      ...current,
      products: current.products.map((product) =>
        product.id === productId
          ? {
              ...product,
              plans: product.plans.map((plan, planIndex) =>
                planIndex === index
                  ? {
                      ...plan,
                      [key]: key === "enabled" ? value : Number(value),
                    }
                  : plan,
              ),
            }
          : product,
      ),
    }));
  };

  const addProductPlan = (productId) => {
    setSettings((current) => {
      return {
        ...current,
        products: current.products.map((product) => {
          if (product.id !== productId || product.plans.length >= 12) {
            return product;
          }
          const usedMonths = new Set(
            product.plans.map((plan) => Number(plan.months)),
          );
          const months = Array.from(
            { length: 12 },
            (_, index) => index + 1,
          ).find((month) => !usedMonths.has(month));
          if (!months) return product;
          return {
            ...product,
            plans: [
              ...product.plans,
              { enabled: true, months, discount: 0 },
            ],
          };
        }),
      };
    });
  };

  const removeProductPlan = (productId, index) => {
    setSettings((current) => {
      return {
        ...current,
        products: current.products.map((product) =>
          product.id === productId && product.plans.length > 1
            ? {
                ...product,
                plans: product.plans.filter(
                  (_, planIndex) => planIndex !== index,
                ),
              }
            : product,
        ),
      };
    });
  };

  const chooseProducts = async () => {
    setPickerError("");
    try {
      const selected = await shopify.resourcePicker({
        type: "product",
        action: "select",
        multiple: 100,
        selectionIds: settings.products.map(({ id }) => ({ id })),
      });
      if (selected) {
        setSettings((current) => ({
          ...current,
          products: selected.map((product) => {
            const existing = current.products.find(
              (currentProduct) => currentProduct.id === product.id,
            );
            return {
              id: product.id,
              title: product.title,
              imageUrl: product.images?.[0]?.originalSrc || "",
              plans: existing?.plans ?? current.plans.map((plan) => ({ ...plan })),
            };
          }),
        }));
      }
    } catch (error) {
      setPickerError(
        error instanceof Error
          ? error.message
          : "The product picker could not be opened.",
      );
    }
  };

  const toggleProduct = (productId) => {
    setSettings((current) => ({
      ...current,
      products: current.products.filter((product) => product.id !== productId),
    }));
  };

  const totalEnabledPlans = settings.products.reduce(
    (total, product) =>
      total + product.plans.filter((plan) => plan.enabled).length,
    0,
  );
  const canAddProductPlan = (plans) => {
    const usedMonths = new Set(plans.map((plan) => Number(plan.months)));
    return (
      plans.length < 12 &&
      Array.from({ length: 12 }, (_, index) => index + 1).some(
        (month) => !usedMonths.has(month),
      )
    );
  };

  return (
    <s-page heading="Subscription setup">
      <fetcher.Form method="post" className={styles.form}>
        <header className={styles.hero}>
          <div className={styles.heroCopy}>
            <span className={styles.eyebrow}>SUBSCRIPTIONS · CONTROL CENTER</span>
            <h2>Make recurring revenue feel effortless</h2>
            <p>
              Choose products, set delivery schedules, and shape a polished
              subscription experience for your customers.
            </p>
          </div>
          <img
            className={styles.heroIcon}
            src="/subscription-app-icon.svg"
            alt="Subscription app icon"
            width="76"
            height="76"
          />
        </header>

        <div className={styles.metrics} aria-label="Subscription setup overview">
          <article className={styles.metricCard}>
            <span className={styles.metricLabel}>Products included</span>
            <strong className={styles.metricValue}>{settings.products.length}</strong>
            <span className={styles.metricHint}>Available for subscriptions</span>
          </article>
          <article className={styles.metricCard}>
            <span className={styles.metricLabel}>Active product offers</span>
            <strong className={styles.metricValue}>
              {totalEnabledPlans}
            </strong>
            <span className={styles.metricHint}>
              Product-specific discounts enabled
            </span>
          </article>
          <article className={`${styles.metricCard} ${styles.metricCardAccent}`}>
            <span className={styles.metricLabel}>Default purchase</span>
            <strong className={styles.metricValueSmall}>
              {settings.defaultPurchaseOption === "one-time"
                ? "One-time"
                : "Subscribe"}
            </strong>
            <span className={styles.metricHint}>Shown when the page loads</span>
          </article>
        </div>

        <input
          type="hidden"
          name="settings"
          value={JSON.stringify(settings)}
          readOnly
        />
        <s-button
          slot="primary-action"
          type="submit"
          disabled={isSaving}
          {...(isSaving ? { loading: true } : {})}
        >
          Save settings
        </s-button>

        {fetcher.data?.error && (
          <s-banner tone="critical" style={{ marginBottom: "16px" }}>
            {fetcher.data.error}
          </s-banner>
        )}
        {pickerError && (
          <s-banner tone="critical" style={{ marginBottom: "16px" }}>
            {pickerError}
          </s-banner>
        )}

        <s-section heading="Products">
          <s-paragraph>
            Choose the products that can be purchased as subscriptions. Shopify
            will attach real selling plans to every variant of each selected
            product. Set a separate delivery schedule and discount beneath each
            product.
          </s-paragraph>
          <s-button type="button" onClick={chooseProducts} variant="secondary">
            Select products
          </s-button>
          {settings.products.length === 0 ? (
            <s-paragraph>No products selected yet.</s-paragraph>
          ) : (
            <div className={styles.productList}>
              {settings.products.map((product) => {
                const productPlans = product.plans ?? settings.plans;
                const enabledProductPlans = productPlans.filter(
                  (plan) => plan.enabled,
                );

                return (
                  <div key={product.id} className={styles.productRow}>
                    {product.imageUrl && (
                      <img
                        src={product.imageUrl}
                        alt=""
                        width="48"
                        height="48"
                        className={styles.productImage}
                      />
                    )}
                    <div className={styles.productInfo}>
                      <div className={styles.productHeading}>
                        <span className={styles.productTitle}>
                          {product.title}
                        </span>
                        <span className={styles.productOfferCount}>
                          {enabledProductPlans.length} active{" "}
                          {enabledProductPlans.length === 1 ? "offer" : "offers"}
                        </span>
                      </div>
                      <div className={styles.productPlanGrid}>
                        {productPlans.map((plan, planIndex) => (
                          <div
                            key={planIndex}
                            className={styles.productPlanCard}
                          >
                            <label className={styles.planToggle}>
                              <input
                                type="checkbox"
                                checked={plan.enabled}
                                onChange={(event) =>
                                  updateProductPlan(
                                    product.id,
                                    planIndex,
                                    "enabled",
                                    event.target.checked,
                                  )
                                }
                              />
                              <span>Enable this offer</span>
                            </label>
                            <Field
                              label="Every (months)"
                              type="number"
                              min="1"
                              max="12"
                              value={plan.months}
                              onChange={(value) =>
                                updateProductPlan(
                                  product.id,
                                  planIndex,
                                  "months",
                                  value,
                                )
                              }
                            />
                            <Field
                              label="Discount (%)"
                              type="number"
                              min="0"
                              max="99"
                              value={plan.discount}
                              onChange={(value) =>
                                updateProductPlan(
                                  product.id,
                                  planIndex,
                                  "discount",
                                  value,
                                )
                              }
                            />
                            <s-button
                              type="button"
                              variant="tertiary"
                              disabled={productPlans.length <= 1}
                              aria-label={`Remove ${plan.months}-month offer for ${product.title}`}
                              onClick={() =>
                                removeProductPlan(product.id, planIndex)
                              }
                            >
                              Remove
                            </s-button>
                          </div>
                        ))}
                      </div>
                      <s-button
                        type="button"
                        variant="secondary"
                        disabled={!canAddProductPlan(productPlans)}
                        onClick={() => addProductPlan(product.id)}
                      >
                        Add discount option
                      </s-button>
                    </div>
                    <s-button
                      type="button"
                      variant="tertiary"
                      onClick={() => toggleProduct(product.id)}
                    >
                      Remove product
                    </s-button>
                  </div>
                );
              })}
            </div>
          )}
        </s-section>

        <s-section heading="Purchase options">
          <Field
            label="Subscription option title"
            value={settings.subscriptionLabel}
            onChange={(value) => updateSetting("subscriptionLabel", value)}
          />
          <Field
            label="One-time purchase title"
            value={settings.oneTimeLabel}
            onChange={(value) => updateSetting("oneTimeLabel", value)}
          />
          <Field
            label="Delivery frequency label"
            value={settings.frequencyLabel}
            onChange={(value) => updateSetting("frequencyLabel", value)}
          />
          <Field
            label="Badge text"
            value={settings.badgeText}
            onChange={(value) => updateSetting("badgeText", value)}
          />
          <label className={styles.field}>
            <span className={styles.fieldLabel}>Default selected option</span>
            <select
              value={settings.defaultPurchaseOption}
              onChange={(event) =>
                updateSetting("defaultPurchaseOption", event.target.value)
              }
              className={styles.input}
            >
              <option value="subscription">Subscription</option>
              <option value="one-time">One-time purchase</option>
            </select>
          </label>
        </s-section>

        <s-section heading="Widget appearance">
          <Field
            label="Accent color"
            type="color"
            value={settings.accentColor}
            onChange={(value) => updateSetting("accentColor", value)}
          />
          <s-paragraph>
            Storefront options are written to each selected product and use
            Shopify selling-plan IDs, so subscription selections are carried
            into the cart and checkout.
          </s-paragraph>
        </s-section>
      </fetcher.Form>

      <s-section slot="aside" heading="Theme setup">
        <s-paragraph>
          After saving, open the product template in the theme editor and add
          the Subscription purchase options app block. App blocks are not
          inserted into themes automatically.
        </s-paragraph>
        <s-paragraph>
          Subscription APIs require a Dev Dashboard app with Shopify approval
          for subscription access. If Shopify rejects the save, review the
          app&apos;s access requests and reinstall it after changing scopes.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers = (headersArgs) => boundary.headers(headersArgs);
