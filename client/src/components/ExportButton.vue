<template>
  <div ref="exporter" class="exporter">
    <!-- @slot Custom trigger; receives `print`. -->
    <slot :print="print">
      <n-button @click="print" round>{{ $t('buttons.print') }}</n-button>
    </slot>
    <iframe ref="iframe" class="print" :src="iframeUrl"></iframe>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted } from "vue";
import router from "../router";
import { postEvent } from "../js/telemetry";
/**
 * Component to print. It uses an iframe to print the page.
 *
 */
const props = defineProps<{
  /**
   * The route of the page to print
   */
  route: string;
  /**
   * The query of the route
   */
  query: any;
}>();
const enabled = ref<boolean>(false);
const iframe = ref<HTMLIFrameElement>();
const shouldPrint = ref(false);
function print() {
  enabled.value = true;
  shouldPrint.value = true;
}
const iframeUrl = computed(() => {
  const url = `${window.location.origin}${router.resolve({
    name: props.route,
    query: { ...props.query, enabled: enabled.value },
  }).href
    }`;
  return url;
});
// Several print buttons can share a page: each one only listens to its own iframe.
function onMessage({ data, source }: MessageEvent) {
  const win = iframe.value?.contentWindow;
  if (!win || source !== win) return;
  if (data === 'print-ready' && shouldPrint.value) {
    shouldPrint.value = false;
    win.postMessage('print', '*');
  }
  else if (data === 'print-done') {
    postEvent("print", {
      props: {
        length: props.query.ids.split(',').length,
        route: props.route,
      }
    });
    enabled.value = false;
  }
}
onMounted(() => window.addEventListener("message", onMessage));
onUnmounted(() => window.removeEventListener("message", onMessage));
defineExpose({ print });
</script>

<style scoped>
.exporter {
  display: contents;
}

.exporter>iframe {
  position: fixed;
  top: 100%;
}
</style>