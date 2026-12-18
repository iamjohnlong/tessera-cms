// The script-tag build: `<script src=".../zelto-app-sdk.js">` exposes `ZeltoApp.connect()`.
import { connect } from "./client";

Object.assign(globalThis, { ZeltoApp: { connect } });
