<template>
  <div class="styles-form">
    <n-form ref="formRef" label-placement="left" label-align="left" :show-feedback="false" :model="value">
      <!-- @slot Sections before the grid ones (solutions page) -->
      <slot></slot>
      <details v-if="grid" class="se-section" open>
        <summary>
          <span class="se-title">{{ $t("forms.grid") }}</span>
          <span class="se-summary">{{ $t("styleEditor.gridSummary", {
            cell: value.grid.cellSize, line: value.grid.borderSize, frame: value.grid.outerBorderSize
          }) }}</span>
        </summary>
        <div class="se-rows">
          <n-form-item :label="$t('forms.cellSize')" path="grid.cellSize">
            <n-input-number v-model:value="value.grid.cellSize" :min="1" :title="$t('tooltips.cellSize')" />
          </n-form-item>
          <n-form-item :label="$t('forms.borderSize')" path="grid.borderSize">
            <n-input-number v-model:value="value.grid.borderSize" :min="0" :title="$t('tooltips.borderSize')" />
          </n-form-item>
          <n-form-item :label="$t('forms.borderColor')" path="grid.borderColor">
            <n-color-picker v-model:value="value.grid.borderColor" :show-alpha="false" size="small" />
          </n-form-item>
          <n-form-item :label="$t('forms.outBorderSize')" path="grid.outerBorderSize">
            <n-input-number v-model:value="value.grid.outerBorderSize" :min="0" :title="$t('tooltips.outBorderSize')" />
          </n-form-item>
          <n-form-item :label="$t('forms.outBorderColor')" path="grid.outerBorderColor">
            <n-color-picker v-model:value="value.grid.outerBorderColor" :show-alpha="false" size="small" />
          </n-form-item>
          <n-form-item :label="$t('forms.spaceWidth')" path="grid.spaceSize">
            <n-input-number v-model:value="value.grid.spaceSize" :min="0" :title="$t('tooltips.spaceWidth')" />
          </n-form-item>
          <n-form-item v-if="defbgcolor" :label="$t('forms.backgroundColor')" path="definition.backgroundColor">
            <n-color-picker v-model:value="value.definition.backgroundColor" :show-alpha="false" size="small" />
          </n-form-item>
        </div>
      </details>
      <details class="se-section">
        <summary>
          <span class="se-title">{{ $t("forms.letters") }}</span>
          <span class="se-summary">{{ fontSummary(value.solutions) }}</span>
        </summary>
        <div class="se-rows">
          <FontSelector v-model="value.solutions" role-prefix="solutions" />
          <AlignmentSelect v-model="value.solutions" role-prefix="solutions" />
        </div>
      </details>
      <details v-if="definition" class="se-section">
        <summary>
          <span class="se-title">{{ $t("forms.definitions") }}</span>
          <span class="se-summary">{{ definitionSummary }} · {{ $t("styleEditor.background") }} {{
            String(value.definition.backgroundColor).toUpperCase() }}</span>
        </summary>
        <div class="se-rows">
          <FontSelector v-model="value.definition" rolePrefix="definition" hide-size />
          <n-form-item :label="$t('forms.minSize')" path="definition.minSize">
            <n-input-number v-model:value="minSize" role="definition-min-size" :min="0.1" :max="maxSize"
              :precision="2" :step="0.1" :title="$t('forms.sizeRangeHelp')" />
          </n-form-item>
          <n-form-item :label="$t('forms.maxSize')" path="definition.maxSize">
            <n-input-number v-model:value="maxSize" role="definition-max-size" :min="minSize" :precision="2"
              :step="0.1" :title="$t('forms.sizeRangeHelp')" />
          </n-form-item>
          <p class="se-help">{{ $t("forms.sizeRangeHelp") }}</p>
          <n-form-item :label="$t('forms.backgroundColor')" path="definition.backgroundColor">
            <n-color-picker v-model:value="value.definition.backgroundColor" :show-alpha="false" size="small" />
          </n-form-item>
          <!-- the line spacing table only applies to the fixed layouts (one size) -->
          <div v-if="minSize === maxSize" class="se-block">
            <p class="se-sub">{{ $t("forms.lineSpacing") }}</p>
            <LineSpacing v-model="value.definition.lineSpacings" :style="value" />
          </div>
        </div>
      </details>
      <details v-if="arrows" class="se-section">
        <summary>
          <span class="se-title">{{ $t("forms.arrows") }}</span>
          <span class="se-summary">{{ $t("styleEditor.arrowSummary", { size: value.arrow.size }) }} · {{
            String(value.arrow.color).toUpperCase() }}</span>
        </summary>
        <div class="se-rows">
          <n-form-item :label="$t('forms.size')" path="arrow.size">
            <n-input-number v-model:value="value.arrow.size" :min="0" />
          </n-form-item>
          <n-form-item :label="$t('forms.color')" path="arrow.color">
            <n-color-picker v-model:value="value.arrow.color" :show-alpha="false" size="small" />
          </n-form-item>
        </div>
      </details>
      <details v-if="format" class="se-section">
        <summary>
          <span class="se-title">{{ $t("styleEditor.page") }}</span>
          <span class="se-summary">{{ pageSummary }}</span>
        </summary>
        <div class="se-rows">
          <format-picker v-model="value.paper"></format-picker>
        </div>
      </details>
    </n-form>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useModel } from "../../js/useModel";
import { GridStyle, TextStyle, definitionSizeRange } from "grid";
import FormatPicker from "./FormatPicker.vue";
import FontSelector from "../fonts/FontSelector.vue";
import AlignmentSelect from "./AlignmentSelect.vue";
import LineSpacing from "./LineSpacing.vue";
/**
 * Form to modify GridStyle.
 */
const props = defineProps<{
  /**
   * The grid to edit
   */
  modelValue: GridStyle;
  /**
   * Show the grid inputs
   */
  grid?: boolean;
  /**
   * Show the definition inputs
   */
  definition?: boolean;
  /**
   * Show the arrows inputs
   */
  arrows?: boolean;
  /**
   * Show the format inputs
   */
  format?: boolean;
  /**
   * Show definition background color input in the grid section 
   */
  defbgcolor?: boolean;
}>();
const emit = defineEmits<{
  /**
   * v-model event
   * @param value The new grid
   */
  (event: "update:modelValue", value: GridStyle): void;
}>();
const value = useModel<GridStyle>(props, emit);
const { t } = useI18n();

/** "Roboto 400 · ×1,00" — what a closed section is set to. */
function fontSummary(text: TextStyle<number | string>) {
  const size = typeof text.size === "number" ? ` · ×${text.size.toFixed(2)}` : "";
  return `${text.family} ${text.weight}${size}`;
}
/**
 * Font size range of the definitions. Styles made before the range existed
 * have neither end: editing one end sets both, from their `size`.
 */
const minSize = computed<number>({
  get: () => definitionSizeRange(value.value).min,
  set: (v: number | null) => {
    const min = v ?? 0.1;
    setRange(min, Math.max(min, definitionSizeRange(value.value).max));
  },
});
const maxSize = computed<number>({
  get: () => definitionSizeRange(value.value).max,
  set: (v: number | null) => {
    const { min } = definitionSizeRange(value.value);
    const max = v ?? min;
    setRange(Math.min(min, max), max);
  },
});
function setRange(min: number, max: number): void {
  value.value.definition.minSize = min;
  value.value.definition.maxSize = max;
}
const definitionSummary = computed(() => {
  const d = value.value.definition;
  const { min, max } = definitionSizeRange(value.value);
  const size = min === max ? `×${min.toFixed(2)}` : `×${min.toFixed(2)}–${max.toFixed(2)}`;
  return `${d.family} ${d.weight} · ${size}`;
});
const pageSummary = computed(() => {
  const p = value.value.paper;
  return t("styleEditor.pageSummary", {
    size: `${p.width} × ${p.height}`,
    orientation: t(`styleEditor.orientation.${p.orientation === "landscape" ? "landscape" : "portrait"}`),
    margin: p.margin.left,
  });
});
</script>

<style scoped>
.n-form {
  display: flex;
  flex-direction: column;
}
</style>
