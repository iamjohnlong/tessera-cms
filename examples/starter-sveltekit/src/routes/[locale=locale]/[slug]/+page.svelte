<script lang="ts">
import Blocks from "#lib/components/Blocks.svelte";
import Live from "#lib/components/Live.svelte";

let { data } = $props();
</script>

<Live {...data.pageLive} />
<h1 class="mx-auto max-w-3xl px-6 pt-12 text-4xl font-bold">{data.page.title}</h1>
<Blocks blocks={data.page.blocks} page={{ id: data.page.id, model: "Page" }} />
