<template>
  <n-config-provider :theme-overrides="themeOverrides">
    <div id="outside"></div>
    <router-view />
  </n-config-provider>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import './api';
import { themeOverrides } from "./theme/naive";

onMounted(async () => {
});
</script>
<style>
/** loader rotation animation */
@keyframes loader {
  from {
    transform: rotate(0deg);
  }

  to {
    transform: rotate(360deg);
  }
}

.rotating {
  animation: rotating 2s linear infinite;
}

.hidden-input {
  position: absolute;
  bottom: 0px;
  left: 0px;
  pointer-events: none;
  visibility: hidden;
  display: block;
}

.title {
  display: flex;
  justify-content: space-between;
}

.title .n-button {
  margin-right: 4px;
}

h2 {
  margin-top: 0;
}

body {
  overflow: hidden;
}

@media print {
  #outisde {
    display: none;
  }
}
</style>
