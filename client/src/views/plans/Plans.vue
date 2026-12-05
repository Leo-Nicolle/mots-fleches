<template>
  <div class="container">
    <h1>{{ $t("plans.title") }}</h1>
    <p class="plans-subtitle">{{ $t("plans.subtitle") }}</p>
    <div class="billing-toggle">
      <n-button :type="!isYearly ? 'primary' : 'default'" @click="isYearly = false" size="large">
        {{ $t("plans.billing.monthly") }}
      </n-button>
      <n-button :type="isYearly ? 'primary' : 'default'" @click="isYearly = true" size="large">
        {{ $t("plans.billing.yearly") }}
      </n-button>
    </div>

    <!-- Plans -->
    <div class="plans-container">
      <!-- Free Plan -->
      <n-card class="plan-card" :bordered="selectedPlan === 'free'" @click="selectPlan('free')">
        <template #header>
          <div class="plan-head">
            <h2>{{ $t("plans.freeTitle") }}</h2>
            <span class="plan-badge">{{ $t("plans.current") }}</span>
          </div>
        </template>

        <p class="price">{{ $t("plans.freePrice") }}</p>

        <ul class="features">
          <li>{{ $t("plans.freeLocal") }}</li>
          <li>{{ $t("plans.freeNoServer") }}</li>
        </ul>

        <template #footer>
          <n-button type="primary" block @click.stop="confirmPlan('free')">
            {{ $t("plans.select") }}
          </n-button>
        </template>
      </n-card>

      <!-- Paid Plans -->
      <n-card v-for="plan in filteredPlans" :key="plan.nickname" class="plan-card"
        :bordered="selectedPlan === plan.nickname" @click="selectPlan(plan.nickname)">
        <template #header>
          <h2>{{ plan.name }}</h2>
        </template>

        <p class="price">{{ formatPrice(plan.price, plan.currency) }} <span class="per">{{ $t("plans.perMonth") }}</span></p>

        <ul class="features">
          <li>{{ plan.limits.grids }} {{ $t("plans.limits.grids") }}</li>
          <li>{{ plan.limits.custom_words }} {{ $t("plans.limits.custom_words") }}</li>
          <li>{{ plan.limits.word_lists }} {{ $t("plans.limits.word_lists") }}</li>
          <li>{{ plan.limits.max_list_size }} {{ $t("plans.limits.max_list_size") }}</li>
        </ul>

        <template #footer>
          <n-button type="primary" block @click.stop="confirmPlan(plan)">
            {{ $t("plans.select") }}
          </n-button>
        </template>
      </n-card>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import { NCard, NButton } from "naive-ui";
import { type Plan } from "database";

const selectedPlan = ref<string | null>(null);
const isYearly = ref<boolean>(false);
const props = defineProps<{
  plans: Plan[];
}>();
const emit = defineEmits<{
  (event: "planSelected", value: Plan): void;
}>();

// Filter plans based on the selected billing cycle
const filteredPlans = computed(() =>
  props.plans.filter((plan) => plan.period === (isYearly.value ? "yearly" : "monthly"))
);

// Format price for display
const formatPrice = (price: number, currency: string) => {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(price / 100); // Convert cents to dollars/euros
};

const selectPlan = (planId: string) => {
  selectedPlan.value = planId;
};

const confirmPlan = (plan: Plan) => {
  emit('planSelected', plan);
};

</script>

<style scoped>
.container {
  display: flex;
  width: 100%;
  height: 100%;
  flex-direction: column;
  align-items: center;
  gap: 20px;
}

.billing-toggle {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 10px;
  margin-bottom: 20px;
  font-size: 16px;
}

.plans-container {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 20px;
}

.plan-card {
  width: 280px;
  cursor: pointer;
  transition: transform 0.2s ease-in-out;
  border: 1px solid #ddd;
  /* Add a light border */
  border-radius: 8px;
  /* Rounded corners */
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
  /* Subtle shadow */
  background-color: #fff;
  /* Ensure a white background */
  padding: 16px;
  /* Add some padding inside the card */
}

h2 {
  margin-bottom: 0;
}

.plans-subtitle {
  margin: 6px 0 0;
  font-size: 15px;
  color: var(--mf-ink-2);
}

.plan-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.plan-badge {
  height: 24px;
  padding: 0 10px;
  border-radius: 12px;
  background: var(--mf-paper);
  border: 1px solid var(--mf-line-strong);
  font-size: 12px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
}

.per {
  font-size: 14px;
  font-weight: 400;
  color: var(--mf-ink-2);
}


.plan-card:hover {
  transform: scale(1.05);
  box-shadow: 0 6px 10px rgba(0, 0, 0, 0.15);
  /* Stronger shadow on hover */
}

.price {
  font-size: 1.5em;
  font-weight: bold;
  text-align: center;
}

.features {
  list-style: none;
  padding: 0;
  text-align: left;
}
</style>
