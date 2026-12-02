// Open state of the Markdown tutorial and the source editor: the app shell needs only this at startup, their logic
// (tutorial.js, source.js and with them the Markdown parser) loads with their windows
import { reactive } from 'vue'

// API for other parts of the app (e.g. the tour): openTutorial({ fromTour, onClose }) opens it (fromTour skips the intro);
// onClose({ finished, created }) runs once when it closes: finished = the last lesson was solved, created = a project was made from it
export const tutorial = reactive({ open: false, fromTour: false, onClose: null })
export const openTutorial = ({ fromTour = false, onClose = null } = {}) => Object.assign(tutorial, { open: true, fromTour, onClose })
export function closeTutorial(result = { finished: false, created: false }) {
  const cb = tutorial.onClose
  Object.assign(tutorial, { open: false, fromTour: false, onClose: null })
  cb?.(result)
}
export const source = reactive({ open: false }) // the source editor (SourceEditor.vue) is shown
