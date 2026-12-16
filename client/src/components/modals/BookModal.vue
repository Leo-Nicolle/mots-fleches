<template>
  <button v-if="mode === 'icon'" type="button" class="mf-icon-btn"
    :aria-label="$t('bookOptions.openFor', { title: book?.title || $t('buttons.newBook') })" @click="show">
    <n-icon size="18">
      <SettingsOutline />
    </n-icon>
  </button>
  <button v-else type="button" class="mf-btn mf-btn--lg book-rename" @click="show">
    <n-icon size="17">
      <PencilOutline />
    </n-icon>
    {{ $t("bookOptions.rename") }}
  </button>
  <MfDialog v-if="book" v-model:show="visible" :title="$t('bookOptions.title')">
    <form id="book-form" class="book-form" @submit.prevent="save">
      <div class="mf-field">
        <label class="mf-label" for="bk-title">{{ $t("forms.title") }}</label>
        <input id="bk-title" v-model="draft.title" class="mf-input" type="text" :placeholder="$t('buttons.newBook')" />
      </div>
      <div class="mf-field">
        <label class="mf-label" for="bk-comment">{{ $t("forms.comment") }}</label>
        <textarea id="bk-comment" v-model="draft.comment" class="mf-textarea" rows="3"
          :placeholder="$t('gridOptions.commentPlaceholder')"></textarea>
      </div>
      <div v-if="api.mode === 'remote' && myGroups.length > 0" class="mf-field">
        <label class="mf-label" for="bk-group">{{ $t("groups.share") }}</label>
        <select id="bk-group" class="mf-select" :value="sharedGroupId ?? ''" :disabled="sharingLoading"
          @change="(e) => onShareChange((e.target as HTMLSelectElement).value ? Number((e.target as HTMLSelectElement).value) : null)">
          <option value="">{{ $t("groups.notShared") }}</option>
          <option v-for="g in myGroups" :key="g.id" :value="g.id">{{ g.name }}</option>
        </select>
      </div>
    </form>
    <template #footer>
      <button type="button" class="mf-btn" @click="visible = false">{{ $t("buttons.cancel") }}</button>
      <button type="submit" form="book-form" class="mf-btn mf-btn--primary">{{ $t("bookOptions.save") }}</button>
    </template>
  </MfDialog>
</template>

<script setup lang="ts">
import { Book } from 'database';
import type { GroupSummary } from 'database';
import { SettingsOutline, PencilOutline } from '@vicons/ionicons5';
import { api } from '../../api';
import { ref, toRaw } from "vue";
import MfDialog from "./MfDialog.vue";

/**
 * Title, comment and sharing of a book. Its styles are set on the book page.
 */
const book = defineModel({
  type: Object as () => Book,
  default: null
});
withDefaults(defineProps<{
  mode?: 'icon' | 'text';
}>(), {
  mode: 'text'
});
const emit = defineEmits(['update']);
const visible = ref(false);
const draft = ref({ title: "", comment: "" });
const myGroups = ref<GroupSummary[]>([]);
const sharedGroupId = ref<number | null>(null);
const sharingLoading = ref(false);

async function loadSharing() {
  if (api.mode !== 'remote' || !book.value) return;
  sharingLoading.value = true;
  try {
    const [groupsRes, sharingRes] = await Promise.all([
      api.remote.fetcher.get('/groups'),
      (api.remote.fetcher as any).get(`/book/${book.value.id}/sharing`),
    ]);
    myGroups.value = groupsRes.data;
    sharedGroupId.value = (sharingRes.data as any).group_id ?? null;
  } catch (e) {
    console.error(e);
  } finally {
    sharingLoading.value = false;
  }
}

async function onShareChange(groupId: number | null) {
  if (!book.value) return;
  try {
    if (groupId === null) {
      await (api.remote as any).unshareBook(sharedGroupId.value ?? 0, book.value.id);
    } else {
      await (api.remote as any).shareBook(groupId, book.value.id);
    }
    sharedGroupId.value = groupId;
  } catch (e) {
    console.error(e);
  }
}

function show() {
  if (!book.value) return;
  draft.value = { title: book.value.title, comment: book.value.comment };
  loadSharing();
  visible.value = true;
}

function save() {
  if (!book.value) return;
  book.value.title = draft.value.title;
  book.value.comment = draft.value.comment;
  api.db.pushBook(toRaw(book.value)).then(() => {
    visible.value = false;
    emit('update');
  });
}
</script>

<style scoped>
.book-form {
  display: flex;
  flex-direction: column;
  gap: 18px;
}
</style>
