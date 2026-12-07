<script setup lang="ts">
const title = 'Hello';
</script>

<template>
  <main class="app">
    <h1 data-testid="hello">
      {{ title }}
    </h1>
    <p>Insight Widget: offline, read-only.</p>
  </main>
</template>

<style>
:root {
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;
}
.app {
  padding: 1.5rem;
}
</style>
