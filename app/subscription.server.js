export const DEFAULT_SETTINGS = {
  subscriptionLabel: "Subscribe & save",
  oneTimeLabel: "One-time purchase",
  frequencyLabel: "Delivery frequency",
  badgeText: "Most popular",
  accentColor: "#234c36",
  defaultPurchaseOption: "subscription",
  products: [],
  plans: [
    { enabled: true, months: 1, discount: 20 },
    { enabled: true, months: 2, discount: 15 },
    { enabled: true, months: 3, discount: 10 },
  ],
};

const PRODUCT_ID_PATTERN = /^gid:\/\/shopify\/Product\/\d+$/;

function parsePlans(rawPlans) {
  if (!Array.isArray(rawPlans)) {
    throw new Error("Subscription frequencies are missing.");
  }
  if (rawPlans.length > 12) {
    throw new Error("You can configure up to 12 monthly frequencies per product.");
  }

  const plans = rawPlans.map((plan) => {
    if (typeof plan?.enabled !== "boolean") {
      throw new Error(
        "Each subscription frequency must be enabled or disabled.",
      );
    }
    const months = Number(plan?.months);
    const discount = Number(plan?.discount);
    if (!Number.isInteger(months) || months < 1 || months > 12) {
      throw new Error("Delivery intervals must be between 1 and 12 months.");
    }
    if (!Number.isInteger(discount) || discount < 0 || discount > 99) {
      throw new Error("Discounts must be between 0% and 99%.");
    }
    return { enabled: plan.enabled, months, discount };
  });
  const enabledPlans = plans.filter((plan) => plan.enabled);

  if (enabledPlans.length === 0) {
    throw new Error("Enable at least one subscription frequency per product.");
  }
  if (
    new Set(enabledPlans.map((plan) => plan.months)).size !==
    enabledPlans.length
  ) {
    throw new Error(
      "Each enabled frequency must use a different number of months per product.",
    );
  }

  return plans;
}

export function parseSettings(rawSettings) {
  let settings;
  try {
    settings = JSON.parse(rawSettings);
  } catch {
    throw new Error(
      "The settings could not be read. Refresh the page and try again.",
    );
  }

  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    throw new Error("Invalid subscription settings.");
  }

  const stringField = (key, fallback, maxLength) => {
    const value =
      typeof settings[key] === "string" ? settings[key].trim() : fallback;
    if (!value || value.length > maxLength) {
      throw new Error(`${key} must be between 1 and ${maxLength} characters.`);
    }
    return value;
  };

  if (!Array.isArray(settings.products)) {
    throw new Error("Select the products that should offer subscriptions.");
  }
  const defaultPlans = parsePlans(
    Array.isArray(settings.plans) ? settings.plans : DEFAULT_SETTINGS.plans,
  );
  const products = settings.products.map((product) => {
    if (
      !product ||
      typeof product.id !== "string" ||
      !PRODUCT_ID_PATTERN.test(product.id)
    ) {
      throw new Error(
        "One or more selected products are invalid. Select them again.",
      );
    }

    const title =
      typeof product.title === "string"
        ? product.title.trim().slice(0, 255)
        : "";
    let imageUrl = "";
    if (typeof product.imageUrl === "string" && product.imageUrl) {
      try {
        const image = new URL(product.imageUrl);
        if (image.protocol === "https:") imageUrl = image.toString();
      } catch {
        imageUrl = "";
      }
    }

    return {
      id: product.id,
      title: title || "Untitled product",
      imageUrl,
      plans: parsePlans(
        Array.isArray(product.plans) ? product.plans : defaultPlans,
      ),
    };
  });
  const uniqueProducts = [
    ...new Map(products.map((product) => [product.id, product])).values(),
  ];
  if (uniqueProducts.length > 100) {
    throw new Error("Select no more than 100 products at a time.");
  }

  if (
    typeof settings.accentColor !== "string" ||
    !/^#[0-9a-f]{6}$/i.test(settings.accentColor)
  ) {
    throw new Error("Choose a valid widget accent color.");
  }
  if (!["subscription", "one-time"].includes(settings.defaultPurchaseOption)) {
    throw new Error("Choose a valid default purchase option.");
  }

  return {
    subscriptionLabel: stringField(
      "subscriptionLabel",
      DEFAULT_SETTINGS.subscriptionLabel,
      80,
    ),
    oneTimeLabel: stringField(
      "oneTimeLabel",
      DEFAULT_SETTINGS.oneTimeLabel,
      80,
    ),
    frequencyLabel: stringField(
      "frequencyLabel",
      DEFAULT_SETTINGS.frequencyLabel,
      80,
    ),
    badgeText:
      typeof settings.badgeText === "string"
        ? settings.badgeText.trim().slice(0, 40)
        : DEFAULT_SETTINGS.badgeText,
    accentColor: settings.accentColor,
    defaultPurchaseOption: settings.defaultPurchaseOption,
    products: uniqueProducts,
    plans: defaultPlans,
  };
}

export function readStoredSettings(row) {
  if (!row)
    return {
      ...DEFAULT_SETTINGS,
      plans: DEFAULT_SETTINGS.plans.map((plan) => ({ ...plan })),
      groupIdsByProduct: {},
    };

  const stored = JSON.parse(row.settings);
  const defaultPlans = Array.isArray(stored.plans)
    ? stored.plans
    : DEFAULT_SETTINGS.plans;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    products: Array.isArray(stored.products)
      ? stored.products.map((product) => ({
          ...product,
          plans: Array.isArray(product.plans)
            ? product.plans.map((plan) => ({ ...plan }))
            : defaultPlans.map((plan) => ({ ...plan })),
        }))
      : [],
    plans: defaultPlans.map((plan) => ({ ...plan })),
    groupIdsByProduct:
      stored.groupIdsByProduct &&
      typeof stored.groupIdsByProduct === "object" &&
      !Array.isArray(stored.groupIdsByProduct)
        ? stored.groupIdsByProduct
        : {},
  };
}

async function graphql(admin, query, variables) {
  const response = await admin.graphql(query, { variables });
  const body = await response.json();
  if (body.errors?.length) {
    throw new Error(body.errors.map((error) => error.message).join("; "));
  }
  if (!body.data) {
    throw new Error(
      "Shopify returned an empty response while saving subscription settings.",
    );
  }
  return body.data;
}

function assertNoUserErrors(errors) {
  if (errors?.length) {
    throw new Error(errors.map((error) => error.message).join("; "));
  }
}

function sellingPlanInput(plan, position) {
  const interval = plan.months === 1 ? "month" : "months";
  return {
    name: `Every ${plan.months} ${interval}`,
    options: [`${plan.months} ${interval}`],
    category: "SUBSCRIPTION",
    position,
    billingPolicy: {
      recurring: { interval: "MONTH", intervalCount: plan.months },
    },
    deliveryPolicy: {
      recurring: { interval: "MONTH", intervalCount: plan.months },
    },
    pricingPolicies:
      plan.discount > 0
        ? [
            {
              fixed: {
                adjustmentType: "PERCENTAGE",
                adjustmentValue: { percentage: plan.discount },
              },
            },
          ]
        : [],
  };
}

async function getSellingPlanGroup(admin, id) {
  if (!id) return null;

  const data = await graphql(
    admin,
    `
      #graphql
      query SubscriptionSellingPlanGroup($id: ID!) {
        node(id: $id) {
          ... on SellingPlanGroup {
            id
            sellingPlans(first: 50) {
              nodes {
                id
                options
              }
            }
            products(first: 250) {
              nodes {
                id
              }
            }
          }
        }
      }
    `,
    { id },
  );
  return data.node;
}

async function createSellingPlanGroup(admin, settings) {
  const data = await graphql(
    admin,
    `
      #graphql
      mutation CreateSubscriptionSellingPlanGroup(
        $input: SellingPlanGroupInput!
        $resources: SellingPlanGroupResourceInput
      ) {
        sellingPlanGroupCreate(input: $input, resources: $resources) {
          sellingPlanGroup {
            id
          }
          userErrors {
            message
          }
        }
      }
    `,
    {
      input: {
        name: settings.subscriptionLabel,
        merchantCode: "Custom subscription app",
        options: ["Delivery frequency"],
        sellingPlansToCreate: settings.plans
          .filter((plan) => plan.enabled)
          .map((plan, index) => sellingPlanInput(plan, index + 1)),
      },
      resources: {
        productIds: settings.products.map((product) => product.id),
        productVariantIds: [],
      },
    },
  );
  const result = data.sellingPlanGroupCreate;
  assertNoUserErrors(result.userErrors);
  if (!result.sellingPlanGroup?.id) {
    throw new Error("Shopify did not return the new subscription plan group.");
  }
  return result.sellingPlanGroup.id;
}

async function updateSellingPlanGroup(admin, group, settings) {
  const desiredByFrequency = new Map(
    settings.plans
      .filter((plan) => plan.enabled)
      .map((plan, index) => [
        `${plan.months} ${plan.months === 1 ? "month" : "months"}`,
        { ...plan, position: index + 1 },
      ]),
  );
  const existingByFrequency = new Map(
    group.sellingPlans.nodes.map((plan) => [plan.options?.[0], plan]),
  );
  const sellingPlansToCreate = [];
  const sellingPlansToUpdate = [];
  const sellingPlansToDelete = [];

  for (const [frequency, plan] of desiredByFrequency) {
    const existing = existingByFrequency.get(frequency);
    if (existing) {
      sellingPlansToUpdate.push({
        id: existing.id,
        ...sellingPlanInput(plan, plan.position),
      });
      existingByFrequency.delete(frequency);
    } else {
      sellingPlansToCreate.push(sellingPlanInput(plan, plan.position));
    }
  }
  for (const existing of existingByFrequency.values()) {
    sellingPlansToDelete.push(existing.id);
  }

  const data = await graphql(
    admin,
    `
      #graphql
      mutation UpdateSubscriptionSellingPlanGroup(
        $id: ID!
        $input: SellingPlanGroupInput!
      ) {
        sellingPlanGroupUpdate(id: $id, input: $input) {
          sellingPlanGroup {
            id
          }
          userErrors {
            message
          }
        }
      }
    `,
    {
      id: group.id,
      input: {
        name: settings.subscriptionLabel,
        merchantCode: "Custom subscription app",
        options: ["Delivery frequency"],
        sellingPlansToCreate,
        sellingPlansToUpdate,
        sellingPlansToDelete,
      },
    },
  );
  const result = data.sellingPlanGroupUpdate;
  assertNoUserErrors(result.userErrors);
  if (!result.sellingPlanGroup?.id) {
    throw new Error(
      "Shopify did not return the updated subscription plan group.",
    );
  }
}

async function syncProductAssociations(admin, group, productIds) {
  const currentIds = new Set(group.products.nodes.map((product) => product.id));
  const desiredIds = new Set(productIds);
  const toAdd = [...desiredIds].filter((id) => !currentIds.has(id));
  const toRemove = [...currentIds].filter((id) => !desiredIds.has(id));

  if (toAdd.length) {
    const data = await graphql(
      admin,
      `
        #graphql
        mutation AddSubscriptionProducts($id: ID!, $productIds: [ID!]!) {
          sellingPlanGroupAddProducts(id: $id, productIds: $productIds) {
            userErrors {
              message
            }
          }
        }
      `,
      { id: group.id, productIds: toAdd },
    );
    assertNoUserErrors(data.sellingPlanGroupAddProducts.userErrors);
  }
  if (toRemove.length) {
    const data = await graphql(
      admin,
      `
        #graphql
        mutation RemoveSubscriptionProducts($id: ID!, $productIds: [ID!]!) {
          sellingPlanGroupRemoveProducts(id: $id, productIds: $productIds) {
            userErrors {
              message
            }
          }
        }
      `,
      { id: group.id, productIds: toRemove },
    );
    assertNoUserErrors(data.sellingPlanGroupRemoveProducts.userErrors);
  }
}

async function setProductMetafields(admin, metafields) {
  for (let index = 0; index < metafields.length; index += 25) {
    const data = await graphql(
      admin,
      `
        #graphql
        mutation SetSubscriptionWidgetMetafields(
          $metafields: [MetafieldsSetInput!]!
        ) {
          metafieldsSet(metafields: $metafields) {
            userErrors {
              message
            }
          }
        }
      `,
      { metafields: metafields.slice(index, index + 25) },
    );
    assertNoUserErrors(data.metafieldsSet.userErrors);
  }
}

export async function syncSubscriptionSettings(admin, previousRow, settings) {
  const previousSettings = readStoredSettings(previousRow);
  const previousGroupIds = previousSettings.groupIdsByProduct ?? {};
  const hasProductGroups = Object.keys(previousGroupIds).length > 0;
  const legacyGroup = hasProductGroups
    ? null
    : await getSellingPlanGroup(admin, previousRow?.sellingPlanGroupId);
  const groupsByProduct = {};
  const groupIdsByProduct = {};

  for (const product of settings.products) {
    let group = await getSellingPlanGroup(
      admin,
      previousGroupIds[product.id],
    );
    const productSettings = {
      ...settings,
      products: [product],
      plans: product.plans,
    };

    if (group) {
      await updateSellingPlanGroup(admin, group, productSettings);
      group = await getSellingPlanGroup(admin, group.id);
      if (!group) {
        throw new Error("An existing product selling-plan group could not be loaded.");
      }
      await syncProductAssociations(admin, group, [product.id]);
      group = await getSellingPlanGroup(admin, group.id);
    } else {
      const groupId = await createSellingPlanGroup(admin, productSettings);
      group = await getSellingPlanGroup(admin, groupId);
    }

    if (!group) {
      throw new Error("Shopify created a product plan group but it could not be loaded.");
    }
    groupsByProduct[product.id] = group;
    groupIdsByProduct[product.id] = group.id;
  }

  const selectedProductIds = new Set(
    settings.products.map((product) => product.id),
  );
  for (const [productId, groupId] of Object.entries(previousGroupIds)) {
    if (selectedProductIds.has(productId)) continue;
    const group = await getSellingPlanGroup(admin, groupId);
    if (group) await syncProductAssociations(admin, group, []);
  }
  if (legacyGroup) {
    await syncProductAssociations(admin, legacyGroup, []);
  }

  return {
    groupsByProduct,
    groupIdsByProduct,
    previousSettings,
  };
}

export async function publishWidgetSettings(
  admin,
  groupsByProduct,
  previousSettings,
  settings,
) {
  const selectedIds = new Set(settings.products.map((product) => product.id));
  const metafields = [];

  for (const product of previousSettings.products) {
    if (!selectedIds.has(product.id)) {
      metafields.push({
        ownerId: product.id,
        namespace: "$app",
        key: "subscription_widget",
        type: "json",
        value: JSON.stringify({ enabled: false }),
      });
    }
  }

  for (const product of settings.products) {
    const group = groupsByProduct[product.id];
    if (!group) {
      throw new Error(
        `Shopify did not return a selling-plan group for ${product.title}.`,
      );
    }
    const plansByFrequency = new Map(
      group.sellingPlans.nodes.map((plan) => [plan.options?.[0], plan]),
    );
    const storefrontSettings = {
        enabled: true,
        groupId: group.id,
        subscriptionLabel: settings.subscriptionLabel,
        oneTimeLabel: settings.oneTimeLabel,
        frequencyLabel: settings.frequencyLabel,
        badgeText: settings.badgeText,
        accentColor: settings.accentColor,
        defaultPurchaseOption: settings.defaultPurchaseOption,
        plans: product.plans
          .filter((plan) => plan.enabled)
          .map((plan) => {
            const interval = plan.months === 1 ? "month" : "months";
            const sellingPlan = plansByFrequency.get(
              `${plan.months} ${interval}`,
            );
            if (!sellingPlan) {
              throw new Error(
                `Shopify did not return the ${plan.months}-month plan for ${product.title}.`,
              );
            }
            return {
              id: sellingPlan.id,
              label: `Every ${plan.months} ${interval}`,
              discount: plan.discount,
            };
          }),
    }
    metafields.push({
      ownerId: product.id,
      namespace: "$app",
      key: "subscription_widget",
      type: "json",
      value: JSON.stringify(storefrontSettings),
    });
  }

  await setProductMetafields(admin, metafields);
}
