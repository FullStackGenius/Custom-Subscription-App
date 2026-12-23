-- CreateTable
CREATE TABLE "SubscriptionSettings" (
    "shop" TEXT NOT NULL PRIMARY KEY,
    "settings" TEXT NOT NULL DEFAULT '{}',
    "sellingPlanGroupId" TEXT
);
