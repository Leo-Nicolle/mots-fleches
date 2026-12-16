<template>
  <div class="confirm-wrap">
    <section class="confirm">
      <div class="confirm-head">
        <span class="confirm-eyebrow">{{ $t("plans.summary") }}</span>
        <h1>{{ $t("plans.planName", { name: plan.name }) }}</h1>
      </div>
      <div class="confirm-price">
        <span class="confirm-amount">{{ formatPrice(plan.price, plan.currency) }}</span>
        <span class="confirm-per">{{ plan.period === 'yearly' ? $t("plans.perYear") : $t("plans.perMonth") }}</span>
        <span class="confirm-spacer"></span>
        <button type="button" class="confirm-change" @click="goBack">{{ $t("plans.change") }}</button>
      </div>
      <ul class="confirm-features">
        <li v-for="k in limitKeys" :key="k">
          <n-icon size="18" color="var(--mf-primary)" aria-hidden="true">
            <CheckIcon />
          </n-icon>
          {{ formatNumber(plan.limits[k]) }} {{ $t(`plans.limits.${k}`) }}
        </li>
      </ul>
      <p class="mf-help">{{ $t("plans.stripeHint") }}</p>
      <div class="confirm-actions">
        <button type="button" class="mf-btn mf-btn--primary mf-btn--lg confirm-pay" @click="proceedToPayment">
          {{ $t("plans.proceedToPayment") }}
        </button>
        <button type="button" class="mf-btn mf-btn--lg" @click="goBack">{{ $t("plans.goBack") }}</button>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">

import { useI18n } from "vue-i18n";
import { CheckmarkOutline as CheckIcon } from "@vicons/ionicons5";
import { Plan } from 'database';
const props = defineProps<{ plan: Plan }>();
const emit = defineEmits<{
  (event: "confirm", value: Plan): void;
  (event: "goBack", value: void): void;
}>();

const { locale } = useI18n();
const limitKeys = ["grids", "custom_words", "word_lists", "max_list_size"] as const;
const formatNumber = (n: number) => new Intl.NumberFormat(locale.value).format(n);
const formatPrice = (price: number, currency: string) => {
  return new Intl.NumberFormat(locale.value, {
    style: "currency",
    currency,
  }).format(price / 100); // Convert cents to dollars/euros
};

const proceedToPayment = () => {
  emit("confirm", props.plan);
};

const goBack = () => {
  emit("goBack");
};
</script>

<style scoped>
.confirm-wrap {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48px 24px;
}

.confirm {
  width: 100%;
  max-width: 480px;
  background: var(--mf-surface);
  border: 1px solid var(--mf-line);
  border-radius: 18px;
  padding: 32px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.confirm-head {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.confirm-eyebrow {
  font-size: 13px;
  font-weight: 600;
  letter-spacing: .08em;
  text-transform: uppercase;
  color: var(--mf-ink-2);
}

.confirm h1 {
  margin: 0;
  font-size: 28px;
  font-weight: 800;
  letter-spacing: -.02em;
}

.confirm-price {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 16px 0;
  border-top: 1px solid var(--mf-line);
  border-bottom: 1px solid var(--mf-line);
}

.confirm-amount {
  font-size: 36px;
  font-weight: 800;
}

.confirm-per {
  font-size: 15px;
  color: var(--mf-ink-2);
}

.confirm-spacer {
  flex: 1;
}

.confirm-change {
  font: inherit;
  cursor: pointer;
  background: none;
  border: 0;
  padding: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--mf-primary);
  text-decoration: underline;
}

.confirm-features {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.confirm-features li {
  display: flex;
  gap: 10px;
  align-items: center;
  font-size: 15px;
}

.confirm-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}

.confirm-pay {
  flex: 1;
}
</style>
