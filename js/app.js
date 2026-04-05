/**
 * Main Application - MQTT connection and UI updates
 */

const MQTT_BROKER_URL = 'wss://mqtt.cloud.ut.ee:8084/mqtt';
const MQTT_TOPIC = 'Tartu/#';

const STATUS_ALIASES = {
    'amb-flash': 'amber-flash',
    'grn-flash': 'green-flash',
    'red-amb': 'red-amber',
    'grn': 'green',
    'amb': 'amber',
};

const BINARY_STATUS_MAP = {
    0: 'green', 1: 'red', 2: 'amber',
    3: 'green-flash', 4: 'red-amber', 5: 'amber-flash', 6: 'dark'
};

// Binary message sizes: <BQB=10, <BQBi=14, <BQBii=18
const BINARY_SIZES = [10, 14, 18];
const STATUS_BYTE_OFFSET = 9; // 1 (version) + 8 (uint64 timestamp)

class TrafficLightApp {
    constructor() {
        this.client = null;
        this.mapManager = null;
        this.messageCount = 0;
    }

    async init() {
        this.mapManager = new MapManager().init();

        const topicCount = await this.mapManager.loadData();
        this.updateStats();

        if (topicCount > 0) {
            this.mapManager.fitToBounds();
        }

        this.connect();
    }

    connect() {
        this.setConnectionStatus('connecting');

        this.client = mqtt.connect(MQTT_BROKER_URL, {
            protocolVersion: 4,     // MQTT 3.1.1 (mosquitto 1.4.15 doesn't support v5)
            reconnectPeriod: 1000,
            connectTimeout: 10000,
            keepalive: 0,           // disable; data stream proves liveness
        });

        this.client.on('connect', () => {
            console.log('MQTT connected');
            this.setConnectionStatus('connected');
            this.client.subscribe(MQTT_TOPIC);
        });

        this.client.on('reconnect', () => {
            this.setConnectionStatus('connecting');
        });

        this.client.on('close', () => {
            this.setConnectionStatus('disconnected');
        });

        this.client.on('error', (error) => {
            console.error('MQTT error:', error);
        });

        this.client.on('message', (topic, payload) => {
            const status = this.parsePayload(payload);
            if (this.mapManager.updateStatus(topic, status)) {
                this.messageCount++;
                this.updateStats();
            }
        });
    }

    parsePayload(payload) {
        // JSON message: starts with '{'
        if (payload[0] === 0x7B) {
            try {
                const data = JSON.parse(new TextDecoder().decode(payload));
                let status = (data.status || 'unknown').toLowerCase()
                    .replace(/ /g, '-').replace(/\//g, '-');
                return STATUS_ALIASES[status] || status;
            } catch (e) {
                return 'unknown';
            }
        }

        // Binary message
        if (BINARY_SIZES.includes(payload.length)) {
            try {
                const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
                const statusByte = view.getUint8(STATUS_BYTE_OFFSET);
                return BINARY_STATUS_MAP[statusByte] || 'unknown';
            } catch (e) {
                return 'unknown';
            }
        }

        return 'unknown';
    }

    setConnectionStatus(status) {
        const el = document.getElementById('connection-status');
        const textEl = el.querySelector('.status-text');

        el.className = status;

        switch (status) {
            case 'connected':
                textEl.textContent = 'Connected';
                break;
            case 'connecting':
                textEl.textContent = 'Connecting...';
                break;
            case 'disconnected':
                textEl.textContent = 'Disconnected';
                break;
        }
    }

    updateStats() {
        document.getElementById('topic-count').textContent = this.mapManager.getTopicCount();
        document.getElementById('message-count').textContent = this.messageCount;
        document.getElementById('active-count').textContent = this.mapManager.getActiveCount();
    }
}

// Initialize app when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    const app = new TrafficLightApp();
    app.init();
});
