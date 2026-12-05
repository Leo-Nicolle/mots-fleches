<template>
  <details class="se-section" open>
    <summary>
      <span class="se-title">{{ $t("forms.gridNum") }}</span>
      <span class="se-summary">{{ value.grids.gridN.family }} {{ value.grids.gridN.weight }}</span>
    </summary>
    <div class="se-rows">
      <FontSelector v-model="value.grids.gridN" role-prefix="gridN" />
      <MarginForm v-model="value.grids.gridN.margin" margin-label role-prefix="margin" />
    </div>
  </details>
  <details class="se-section">
    <summary>
      <span class="se-title">{{ $t("forms.wordIndex") }}</span>
      <span class="se-summary">{{ value.words.family }} {{ value.words.weight }}</span>
    </summary>
    <div class="se-rows">
      <FontSelector v-model="value.words" role-prefix="wordIndex" />
    </div>
  </details>
  <details class="se-section">
    <summary>
      <span class="se-title">{{ $t("forms.wordLength") }}</span>
      <span class="se-summary">{{ value.size.family }} {{ value.size.weight }}</span>
    </summary>
    <div class="se-rows">
      <FontSelector v-model="value.size" role-prefix="wordLength" />
    </div>
  </details>
  <details class="se-section">
    <summary>
      <span class="se-title">{{ $t("forms.pagination") }}</span>
      <span class="se-summary">{{ $t("styleEditor.startAt", { n: value.pagination.startIdx }) }}</span>
    </summary>
    <div class="se-rows">
      <PaginationStyle v-model="value.pagination" role-prefix="pagination" />
    </div>
  </details>
  <details class="se-section">
    <summary>
      <span class="se-title">{{ $t("forms.solutionsGrid") }}</span>
      <span class="se-summary">{{ $t("styleEditor.perPage", { rows: value.grids.rows, cols: value.grids.cols }) }}</span>
    </summary>
    <div class="se-rows">
      <n-form-item :label="$t('forms.rows')" path="rows">
        <n-input-number v-model:value="value.grids.rows" />
      </n-form-item>
      <n-form-item :label="$t('forms.cols')" path="cols">
        <n-input-number v-model:value="value.grids.cols" />
      </n-form-item>
    </div>
  </details>
</template>

<script setup lang="ts">
import { watch, toRaw } from "vue";
import FontSelector from "../fonts/FontSelector.vue";
import PaginationStyle from "./PaginationStyle.vue";
import MarginForm from "./MarginForm.vue";
import { useModel } from "../../js/useModel";
import { SolutionStyle } from "grid";
/**
 * Form to modify SolutionStyle.
 */
const props = defineProps<{
  /**
   * The SolutionStyle to edit
   */
  modelValue: SolutionStyle;
}>();
const emit = defineEmits<{
  /**
   * v-model event
   * @param value The new SolutionStyle
   */
  (event: "update:modelValue", value: SolutionStyle): void;
}>();
const value = useModel<SolutionStyle>(props, emit);

</script>

