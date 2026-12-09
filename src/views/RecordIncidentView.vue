<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useIncidentsStore } from '../stores/incidents'
import { supabase } from '../lib/supabase'

// Record a new incident: one row per offense, like the imported blotters.
// The database sets who encoded it and when, fills the station fields, and
// re-checks everything validated here (record_incidents migration).
const router = useRouter()
const store = useIncidentsStore()
const { filterOptions } = storeToRefs(store)

const STATUSES = ['Under Investigation', 'Cleared', 'Solved']
const manilaDate = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
const manilaTime = () =>
  new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit' })

const blank = () => ({
  blotterno: '',
  incidentType: '',
  offense: '',
  offenseType: '',
  modus: '',
  dateCommitted: manilaDate(),
  timeCommitted: '',
  dateReported: manilaDate(),
  timeReported: manilaTime(),
  barangay: '',
  street: '',
  typeOfPlace: '',
  suspectRaw: '',
  victimRaw: '',
  narrative: '',
  caseStatus: 'Under Investigation',
  caseSolveType: '',
  lat: null,
  lng: null,
})
const form = reactive(blank())
const saving = ref(false)
const error = ref(null)
const saved = ref(null) // { id, blotterno, offense }
const today = manilaDate()

const problems = computed(() => {
  const p = []
  if (!form.blotterno.trim()) p.push('Enter the blotter no.')
  if (!form.offense.trim()) p.push('Enter the offense.')
  if (!form.dateCommitted) p.push('Enter the date committed.')
  else if (form.dateCommitted > today) p.push('Date committed cannot be in the future.')
  if (form.dateReported && form.dateCommitted && form.dateReported < form.dateCommitted)
    p.push('Date reported cannot be before the date committed.')
  if (!form.barangay.trim()) p.push('Enter the barangay.')
  if (form.lat == null) p.push('Click the map to pin where it happened.')
  if (!form.narrative.trim()) p.push('Write the narrative.')
  return p
})

async function save() {
  error.value = null
  if (problems.value.length) {
    error.value = problems.value[0]
    return
  }
  saving.value = true
  try {
    const id = await store.createIncident(form)
    saved.value = { id, blotterno: form.blotterno.trim(), offense: form.offense.trim() }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  } catch (e) {
    error.value = e.message || String(e)
  } finally {
    saving.value = false
  }
}

// After saving: the same blotter under another offense keeps every field but
// the offense; a new incident starts from a blank form.
function anotherOffense() {
  form.offense = ''
  form.offenseType = ''
  saved.value = null
}
function newIncident() {
  Object.assign(form, blank())
  saved.value = null
  placePin(null)
}
const viewOnMap = () => router.push({ name: 'hotspot-map', query: { incident: saved.value.id } })

// ---------- Location picker ----------
const mapEl = ref(null)
let map = null
let pin = null
const locating = ref(false)
const locateError = ref(null)

function placePin(latlng, zoom) {
  if (!map) return
  if (pin) {
    map.removeLayer(pin)
    pin = null
  }
  if (!latlng) {
    form.lat = form.lng = null
    return
  }
  form.lat = Math.round(latlng.lat * 1e6) / 1e6
  form.lng = Math.round(latlng.lng * 1e6) / 1e6
  pin = L.circleMarker(latlng, { radius: 9, color: '#ffffff', weight: 2.5, fillColor: '#e85d04', fillOpacity: 0.95 }).addTo(map)
  if (zoom) map.setView(latlng, zoom)
}

function useMyLocation() {
  locateError.value = null
  if (!navigator.geolocation) {
    locateError.value = 'This browser cannot share its location.'
    return
  }
  locating.value = true
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      locating.value = false
      placePin(L.latLng(pos.coords.latitude, pos.coords.longitude), 17)
    },
    (err) => {
      locating.value = false
      locateError.value = err.code === 1 ? 'Location permission was denied.' : 'Could not get your location.'
    },
    { enableHighAccuracy: true, timeout: 10000 }
  )
}

// Choosing a known barangay centres the map on its past incidents (until a pin is placed).
watch(
  () => form.barangay,
  async (b) => {
    const name = b.trim().toUpperCase()
    if (!map || form.lat != null || !filterOptions.value.barangays.includes(name)) return
    const { data } = await supabase
      .from('incidents')
      .select('lat, lng')
      .eq('barangay', name)
      .is('coord_flag', null)
      .not('lat', 'is', null)
      .limit(500)
    if (!data?.length || form.lat != null) return
    const mean = (k) => data.reduce((s, r) => s + Number(r[k]), 0) / data.length
    map.setView([mean('lat'), mean('lng')], 15)
  }
)

// The form is hidden (v-show) while the success card shows; re-measure the map when it returns.
watch(saved, (s) => {
  if (!s) nextTick(() => map && map.invalidateSize())
})

onMounted(() => {
  if (!filterOptions.value.barangays.length) store.fetchFilterOptions()
  map = L.map(mapEl.value).setView([8.9475, 125.5406], 13)
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(map)
  map.on('click', (e) => placePin(e.latlng))
})

onBeforeUnmount(() => {
  if (map) map.remove()
  map = null
})
</script>

<template>
  <div class="record">
    <div v-if="saved" class="card done" role="status">
      <h2>Incident recorded</h2>
      <p>
        Blotter <strong class="mono">{{ saved.blotterno }}</strong> ({{ saved.offense }}) is saved. It now shows on the
        map, the Dashboard, the heat map and patrol zones.
      </p>
      <div class="actions">
        <button class="btn primary" @click="viewOnMap">View on map</button>
        <button class="btn" @click="anotherOffense">Add another offense to this blotter</button>
        <button class="btn" @click="newIncident">Record a new incident</button>
        <RouterLink class="btn" :to="{ name: 'incidents' }">Back to Incidents</RouterLink>
      </div>
    </div>

    <form v-show="!saved" class="sheet" novalidate @submit.prevent="save">
      <p class="lead">
        Encode one blotter entry. A blotter filed under several offenses is recorded once per offense, with the same
        blotter no. Records cannot be edited after saving, so check them first. Fields marked * are required.
      </p>

      <section class="card">
        <h3>Blotter</h3>
        <div class="grid">
          <label class="field">
            <span>Blotter no. *</span>
            <input v-model="form.blotterno" class="control mono" placeholder="e.g. 167004000-202612-0001" />
          </label>
          <label class="field">
            <span>Incident type</span>
            <input v-model="form.incidentType" class="control" list="incident-types" placeholder="e.g. (Incident) Theft" />
          </label>
          <label class="field wide">
            <span>Offense *</span>
            <input v-model="form.offense" class="control" list="offenses" placeholder="Start typing to pick from the list" />
          </label>
          <label class="field">
            <span>Offense type</span>
            <input v-model="form.offenseType" class="control" list="offense-types" placeholder="e.g. Crimes Against Property" />
          </label>
          <label class="field">
            <span>Modus</span>
            <input v-model="form.modus" class="control" placeholder="e.g. Snatching" />
          </label>
        </div>
      </section>

      <section class="card">
        <h3>When</h3>
        <div class="grid four">
          <label class="field">
            <span>Date committed *</span>
            <input v-model="form.dateCommitted" type="date" class="control" :max="today" />
          </label>
          <label class="field">
            <span>Time committed</span>
            <input v-model="form.timeCommitted" type="time" class="control" />
          </label>
          <label class="field">
            <span>Date reported</span>
            <input v-model="form.dateReported" type="date" class="control" :max="today" />
          </label>
          <label class="field">
            <span>Time reported</span>
            <input v-model="form.timeReported" type="time" class="control" />
          </label>
        </div>
      </section>

      <section class="card">
        <h3>Where</h3>
        <div class="grid">
          <label class="field">
            <span>Barangay *</span>
            <input v-model="form.barangay" class="control" list="barangays" placeholder="e.g. AMPAYON" />
          </label>
          <label class="field">
            <span>Type of place</span>
            <input v-model="form.typeOfPlace" class="control" list="places" placeholder="e.g. Along the street" />
          </label>
          <label class="field wide">
            <span>Street / purok</span>
            <input v-model="form.street" class="control" placeholder="e.g. Purok 6, National Highway" />
          </label>
        </div>
        <div class="map-head">
          <span>Location * <em>Click the map where it happened; click again to move the pin.</em></span>
          <span class="map-tools">
            <button type="button" class="btn small" :disabled="locating" @click="useMyLocation">
              {{ locating ? 'Locating…' : 'Use my location' }}
            </button>
            <button v-if="form.lat != null" type="button" class="btn small" @click="placePin(null)">Clear pin</button>
          </span>
        </div>
        <div ref="mapEl" class="picker"></div>
        <p class="coords">
          <template v-if="form.lat != null">Pinned at <span class="mono">{{ form.lat }}, {{ form.lng }}</span></template>
          <template v-else>No pin yet.</template>
          <span v-if="locateError" class="warn"> {{ locateError }}</span>
        </p>
      </section>

      <section class="card">
        <h3>People and narrative</h3>
        <p class="hint">
          Write each person as <span class="mono">NAME (age/sex/status/nationality/occupation)</span>, separated by commas,
          e.g. <span class="mono">JUAN DELA CRUZ (34/Male/At-Large/Filipino/Driver)</span>. Use UNIDENTIFIED when the name
          is not known.
        </p>
        <div class="grid">
          <label class="field wide">
            <span>Suspect(s)</span>
            <textarea v-model="form.suspectRaw" class="control" rows="2"></textarea>
          </label>
          <label class="field wide">
            <span>Victim(s)</span>
            <textarea v-model="form.victimRaw" class="control" rows="2"></textarea>
          </label>
          <label class="field wide">
            <span>Narrative *</span>
            <textarea v-model="form.narrative" class="control" rows="6" placeholder="What happened, as written in the blotter"></textarea>
          </label>
        </div>
      </section>

      <section class="card">
        <h3>Status</h3>
        <div class="grid">
          <label class="field">
            <span>Case status *</span>
            <select v-model="form.caseStatus" class="control">
              <option v-for="s in STATUSES" :key="s" :value="s">{{ s }}</option>
            </select>
          </label>
          <label v-if="form.caseStatus !== 'Under Investigation'" class="field">
            <span>How it was solved / cleared</span>
            <input v-model="form.caseSolveType" class="control" list="solve-types" placeholder="e.g. SOLVED (FILED-ARRESTED)" />
          </label>
        </div>
      </section>

      <div class="footer">
        <p v-if="error" class="error" role="alert">⚠ {{ error }}</p>
        <RouterLink class="btn" :to="{ name: 'incidents' }">Cancel</RouterLink>
        <button type="submit" class="btn primary" :disabled="saving">{{ saving ? 'Saving…' : 'Save incident' }}</button>
      </div>

      <datalist id="incident-types"><option v-for="v in filterOptions.incidentTypes" :key="v" :value="v" /></datalist>
      <datalist id="offenses"><option v-for="v in filterOptions.offenses" :key="v" :value="v" /></datalist>
      <datalist id="offense-types"><option v-for="v in filterOptions.offenseTypes" :key="v" :value="v" /></datalist>
      <datalist id="barangays"><option v-for="v in filterOptions.barangays" :key="v" :value="v" /></datalist>
      <datalist id="places"><option v-for="v in filterOptions.typesOfPlace" :key="v" :value="v" /></datalist>
      <datalist id="solve-types"><option v-for="v in filterOptions.caseSolveTypes" :key="v" :value="v" /></datalist>
    </form>
  </div>
</template>

<style scoped>
.record {
  max-width: 960px;
}

.sheet {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.lead,
.hint {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-muted);
}

.hint {
  margin-bottom: 12px;
}

.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 16px;
}

h2,
h3 {
  margin: 0 0 12px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
}

h2 {
  font-size: 16px;
}

.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.grid.four {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}

.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field.wide {
  grid-column: 1 / -1;
}

.field > span,
.map-head > span:first-child {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: var(--text-muted);
}

.map-head em {
  font-style: normal;
  text-transform: none;
  letter-spacing: 0;
  margin-left: 6px;
}

.control {
  padding: 8px 10px;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text);
  font-size: 13px;
  font-family: inherit;
  width: 100%;
  box-sizing: border-box;
}

textarea.control {
  resize: vertical;
  line-height: 1.5;
}

.control:focus {
  outline: none;
  border-color: var(--accent);
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.map-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin: 16px 0 8px;
}

.map-tools {
  display: flex;
  gap: 8px;
}

.picker {
  height: 320px;
  border-radius: 8px;
  border: 1px solid var(--border);
  overflow: hidden;
  cursor: crosshair;
}

.coords {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--text-muted);
}

.warn {
  color: #f0883e;
}

.footer {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.error {
  margin: 0 auto 0 0;
  font-size: 13px;
  color: #f85149;
}

.btn {
  padding: 8px 14px;
  background: transparent;
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
}

.btn:hover {
  border-color: var(--accent);
}

.btn.primary {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}

.btn.small {
  padding: 5px 10px;
  font-size: 12px;
}

.btn:disabled {
  opacity: 0.55;
  cursor: default;
}

.done p {
  margin: 0 0 14px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-muted);
}

.done strong {
  color: var(--text);
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

@media (max-width: 900px) {
  .grid,
  .grid.four {
    grid-template-columns: 1fr;
  }
}
</style>
