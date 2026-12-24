import { createApp } from 'vue';
import App from './ui/App.vue';
import { browser } from './platform/browser';
import './ui/style.css';

createApp(App, { platform: browser }).mount('#app');
