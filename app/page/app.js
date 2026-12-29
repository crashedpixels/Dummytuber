// DummyTuber: a small VTuber app with its own Live2D reader, renderer and physics. This starts the parts of the page, in an order that
// matters: view.js pulls in what it draws on, settings.js fills in fields the others set up, and start.js needs everything.
import './page.js';
import './view.js';
import './draw.js';
import './models.js';
import './webcam.js';
import './trackers.js';
import './network_trackers.js';
import './mic.js';
import './motions.js';
import './actions.js';
import './controller.js';
import './throwing.js';
import './rules.js';
import './connections.js';
import './recording.js';
import './loop.js';
import './obs.js';
import './settings.js';
import './backup.js';
import './editor.js';
import './start.js';
