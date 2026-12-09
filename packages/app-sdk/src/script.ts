// The script-tag build: `<script src=".../tessera-app-sdk.js">` exposes `TesseraApp.connect()`.
import { connect } from "./client";

Object.assign(globalThis, { TesseraApp: { connect } });
