<script setup>
import { computed, onMounted, ref } from 'vue';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Dialog from 'primevue/dialog';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Rating from 'primevue/rating';
import Textarea from 'primevue/textarea';
import { apiRequest, formatApiError, isValidUserEmail } from './api.js';

const STORAGE_KEY = 'punk-beer-x-user';

const email = ref('');
const emailDraft = ref('');
const emailError = ref('');
const query = ref('');
const searching = ref(false);
const searchError = ref('');
const result = ref(null);

const selectedBeer = ref(null);
const dialogOpen = ref(false);
const ratingsLoading = ref(false);
const ratingsError = ref('');
const ratingsPayload = ref(null);
const ratingValue = ref(0);
const comments = ref('');
const submitError = ref('');
const submitting = ref(false);
const loadingMore = ref(false);
const loadMoreError = ref('');

const RATINGS_PAGE_SIZE = 20;
const signedIn = computed(() => isValidUserEmail(email.value));
const visibleRatings = computed(() => ratingsPayload.value?.ratings || []);

onMounted(() => {
  const saved = localStorage.getItem(STORAGE_KEY) || '';
  email.value = saved;
  emailDraft.value = saved;
});

function saveEmail() {
  const next = emailDraft.value.trim();
  searchError.value = '';
  if (!isValidUserEmail(next)) {
    emailError.value = 'Enter an email that contains @ and a domain such as you@example.com.';
    return;
  }
  emailError.value = '';
  searchError.value = '';
  email.value = next;
  localStorage.setItem(STORAGE_KEY, next);
}

async function searchBeers() {
  searchError.value = '';

  if (!signedIn.value) {
    searchError.value = 'Save a valid x-user email before searching.';
    return;
  }
  if (!query.value.trim()) {
    searchError.value = 'Enter a beer name to search.';
    return;
  }

  searching.value = true;
  try {
    result.value = await apiRequest(`/api/beers?name=${encodeURIComponent(query.value.trim())}`, {
      user: email.value,
    });
  } catch (error) {
    searchError.value = formatApiError(error);
    result.value = null;
  } finally {
    searching.value = false;
  }
}

async function openBeer(beer) {
  selectedBeer.value = beer;
  dialogOpen.value = true;
  ratingValue.value = 0;
  comments.value = '';
  submitError.value = '';
  ratingsError.value = '';
  loadMoreError.value = '';
  ratingsPayload.value = null;
  ratingsLoading.value = true;

  try {
    ratingsPayload.value = await apiRequest(
      `/api/beers/${beer.id}/ratings?limit=${RATINGS_PAGE_SIZE}&offset=0`,
      { user: email.value },
    );
  } catch (error) {
    ratingsError.value = formatApiError(error);
  } finally {
    ratingsLoading.value = false;
  }
}

async function submitRating() {
  submitError.value = '';
  if (!ratingValue.value || ratingValue.value < 1 || ratingValue.value > 5) {
    submitError.value = 'Choose a rating from 1 to 5 stars.';
    return;
  }

  submitting.value = true;
  try {
    await apiRequest(`/api/beers/${selectedBeer.value.id}/ratings`, {
      method: 'POST',
      user: email.value,
      body: {
        rating: ratingValue.value,
        comments: comments.value.trim() ? comments.value.trim() : undefined,
      },
    });
    comments.value = '';
    ratingValue.value = 0;
    ratingsPayload.value = await apiRequest(
      `/api/beers/${selectedBeer.value.id}/ratings?limit=${RATINGS_PAGE_SIZE}&offset=0`,
      { user: email.value },
    );
  } catch (error) {
    submitError.value = formatApiError(error);
  } finally {
    submitting.value = false;
  }
}

async function loadMoreRatings() {
  if (!selectedBeer.value || ratingsPayload.value?.next_offset == null || loadingMore.value) return;

  loadingMore.value = true;
  loadMoreError.value = '';
  try {
    const next = await apiRequest(
      `/api/beers/${selectedBeer.value.id}/ratings?limit=${RATINGS_PAGE_SIZE}&offset=${ratingsPayload.value.next_offset}`,
      { user: email.value },
    );
    ratingsPayload.value = {
      ...next,
      ratings: [...(ratingsPayload.value.ratings || []), ...(next.ratings || [])],
    };
  } catch (error) {
    loadMoreError.value = formatApiError(error);
  } finally {
    loadingMore.value = false;
  }
}
</script>

<template>
  <div class="app-shell">
    <header class="hero">
      <h1>Punk Beer Ratings</h1>
      <p>
        Search the Punk catalog through the local API, then leave a 1–5 star rating. Your email is
        sent as the <code>x-user</code> header and remembered in this browser.
      </p>
    </header>

    <section class="panel identity">
      <div class="field">
        <label for="email">Your email (x-user)</label>
        <InputText
          id="email"
          v-model="emailDraft"
          type="email"
          placeholder="you@example.com"
          autocomplete="email"
          @keyup.enter="saveEmail"
        />
      </div>
      <Button label="Save email" @click="saveEmail" />
    </section>
    <p v-if="emailError" class="error-text">{{ emailError }}</p>
    <Message v-if="signedIn" severity="success" :closable="false" style="margin-top: 0.75rem">
      Signed in as {{ email }}
    </Message>

    <section class="panel search-row" style="margin-top: 1rem">
      <div class="field">
        <label for="query">Beer name</label>
        <InputText
          id="query"
          v-model="query"
          placeholder="ipa"
          @keyup.enter="searchBeers"
        />
      </div>
      <Button label="Search" :loading="searching" @click="searchBeers" />
    </section>
    <p v-if="searchError" class="error-text">{{ searchError }}</p>
    <p v-if="searching" class="results-meta">Searching…</p>

    <p v-if="result && !searching" class="results-meta">
      {{ result.count }} beer{{ result.count === 1 ? '' : 's' }} matching “{{ result.query }}”
    </p>
    <p v-else-if="!searching && !searchError" class="empty">Search for a beer name to get started.</p>

    <div v-if="result" class="beer-grid">
      <Card v-for="beer in result.beers" :key="beer.id" class="beer-card">
        <template #title>{{ beer.name }}</template>
        <template #subtitle>First brewed {{ beer.first_brewed }}</template>
        <template #content>
          <p>{{ beer.description }}</p>
          <ul class="pairings">
            <li v-for="pairing in beer.food_pairing" :key="pairing">{{ pairing }}</li>
          </ul>
        </template>
        <template #footer>
          <Button label="View ratings" text @click="openBeer(beer)" />
        </template>
      </Card>
    </div>

    <Dialog
      v-model:visible="dialogOpen"
      modal
      :header="selectedBeer ? selectedBeer.name : 'Beer'"
      :style="{ width: 'min(640px, 94vw)' }"
      :content-style="{ maxHeight: '75vh', overflow: 'auto' }"
    >
      <div v-if="selectedBeer" class="dialog-body">
        <p>{{ selectedBeer.description }}</p>
        <p class="meta">First brewed {{ selectedBeer.first_brewed }}</p>
        <ul class="pairings">
          <li v-for="pairing in selectedBeer.food_pairing" :key="pairing">{{ pairing }}</li>
        </ul>

        <p v-if="ratingsLoading">Loading ratings…</p>
        <p v-else-if="ratingsError" class="error-text">{{ ratingsError }}</p>
        <template v-else-if="ratingsPayload">
          <p>
            {{ ratingsPayload.count }} rating{{ ratingsPayload.count === 1 ? '' : 's' }}
            <span v-if="ratingsPayload.average !== null">
              · average {{ ratingsPayload.average }}
            </span>
          </p>

          <form class="rating-form" @submit.prevent="submitRating">
            <div class="field">
              <label for="beer-rating">Your rating</label>
              <Rating id="beer-rating" v-model="ratingValue" :cancel="false" />
            </div>
            <div class="field" style="flex-basis: 100%">
              <label for="comments">Comments (optional)</label>
              <Textarea id="comments" v-model="comments" rows="3" auto-resize maxlength="1000" />
              <span class="hint">{{ comments.length }} / 1000</span>
            </div>
            <p v-if="submitError" class="error-text" style="flex-basis: 100%">{{ submitError }}</p>
            <Button type="submit" label="Submit rating" :loading="submitting" :disabled="ratingsLoading" />
          </form>

          <p v-if="ratingsPayload.count > visibleRatings.length" class="hint">
            Showing {{ visibleRatings.length }} of {{ ratingsPayload.count }} ratings, newest first.
          </p>
          <ul v-if="visibleRatings.length" class="ratings-list">
            <li v-for="item in visibleRatings" :key="item.id">
              <strong>{{ item.rating }} / 5</strong>
              · {{ item.user_email }}
              <div v-if="item.comments">{{ item.comments }}</div>
            </li>
          </ul>
          <p v-else class="empty">No ratings yet. Be the first.</p>
          <p v-if="loadMoreError" class="error-text">{{ loadMoreError }}</p>
          <Button
            v-if="ratingsPayload.next_offset != null"
            label="Load more"
            :loading="loadingMore"
            @click="loadMoreRatings"
          />
        </template>
      </div>
    </Dialog>
  </div>
</template>
