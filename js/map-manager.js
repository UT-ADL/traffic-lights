/**
 * Map Manager - Handles Leaflet map and traffic light markers
 */

class MapManager {
    constructor() {
        // Default center: Tartu, Estonia
        this.defaultCenter = [58.378, 26.729];
        this.defaultZoom = 14;

        // HTML entity map for escaping
        this.htmlEntities = {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        };

        // Status colors for stop lines
        this.statusColors = {
            'green': '#27ae60',
            'red': '#e74c3c',
            'amber': '#f39c12',
            'green-flash': '#27ae60',
            'red-amber': '#e74c3c',
            'amber-flash': '#f39c12',
            'dark': '#7f8c8d',
            'unknown': '#bdc3c7'
        };

        // Store markers and lines by topic
        this.stopLines = {};      // topic -> {polyline, trafficLights: [...]}
        this.topicStatus = {};    // topic -> status

        this.map = null;
        this.dataLoaded = false;
    }

    init() {
        // Initialize map
        this.map = L.map('map').setView(this.defaultCenter, this.defaultZoom);

        // Define base layers
        const streetMap = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
            subdomains: 'abcd',
            maxNativeZoom: 20,
            maxZoom: 21
        });

        // 3Di orthophoto - Tartu 2025
        const orthoPhoto = L.tileLayer.wms('https://wms.3di.ee/mapproxy/tartu2025/service', {
            layers: 'Ortofoto',
            format: 'image/jpeg',
            attribution: '&copy; <a href="https://3di.ee">3Di</a>',
            maxZoom: 21
        });

        // Add default layer (orthophoto)
        orthoPhoto.addTo(this.map);

        // Add layer control in top-right corner
        const baseLayers = {
            'Street Map': streetMap,
            'Orthophoto': orthoPhoto
        };
        L.control.layers(baseLayers, null, { position: 'topright' }).addTo(this.map);

        return this;
    }

    async loadData() {
        try {
            const response = await fetch('data/stop_lines.json');
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            const data = await response.json();
            this.createMarkers(data);
            this.dataLoaded = true;
            console.log(`Loaded ${data.topics.length} topics`);
            return data.topics.length;
        } catch (error) {
            console.error('Failed to load stop lines data:', error);
            return 0;
        }
    }

    createMarkers(data) {
        for (const topic of data.topics) {
            const stopLineData = data.stopLines[topic];
            if (!stopLineData || !stopLineData.coordinates.length) continue;

            // Create stop line polyline
            const coords = stopLineData.coordinates.map(c => [c[0], c[1]]);
            const polyline = L.polyline(coords, {
                color: this.statusColors['unknown'],
                weight: 10,
                opacity: 0.9
            }).addTo(this.map);

            // Bind popup
            polyline.bindPopup(this.createPopupContent(topic, 'unknown'));

            // Store traffic light markers
            const trafficLights = [];
            for (const tl of stopLineData.trafficLights || []) {
                if (tl.coordinates && tl.coordinates.length > 0) {
                    // Use the center of the traffic light way
                    const tlCoords = tl.coordinates;
                    const centerLat = tlCoords.reduce((sum, c) => sum + c[0], 0) / tlCoords.length;
                    const centerLon = tlCoords.reduce((sum, c) => sum + c[1], 0) / tlCoords.length;

                    const marker = L.marker([centerLat, centerLon], {
                        icon: this.createTrafficLightIcon('unknown')
                    }).addTo(this.map);

                    marker.bindPopup(this.createPopupContent(topic, 'unknown'));
                    trafficLights.push(marker);
                }
            }

            this.stopLines[topic] = {
                polyline: polyline,
                trafficLights: trafficLights
            };
            this.topicStatus[topic] = 'unknown';
        }
    }

    createTrafficLightIcon(status) {
        // Validate status against whitelist to prevent class injection
        const safeStatus = this.statusColors[status] ? status : 'unknown';
        const html = `
            <div class="traffic-light-icon ${safeStatus}">
                <div class="light red-light ${safeStatus === 'red' || safeStatus === 'red-amber' ? 'active' : ''}"></div>
                <div class="light amber-light ${safeStatus === 'amber' || safeStatus === 'amber-flash' || safeStatus === 'red-amber' ? 'active' : ''}"></div>
                <div class="light green-light ${safeStatus === 'green' || safeStatus === 'green-flash' ? 'active' : ''}"></div>
            </div>
        `;

        return L.divIcon({
            html: html,
            className: 'stop-line-marker',
            iconSize: [16, 32],
            iconAnchor: [8, 16]
        });
    }

    escapeHtml(str) {
        return String(str).replace(/[&<>"']/g, c => this.htmlEntities[c] || c);
    }

    createPopupContent(topic, status) {
        const safeTopic = this.escapeHtml(topic);
        const safeStatus = this.escapeHtml(this.formatStatus(status));
        // Status class is validated against whitelist, safe to use directly
        const statusClass = this.statusColors[status] ? status : 'unknown';
        return `
            <div class="popup-content">
                <div class="popup-title">${safeTopic}</div>
                <div class="popup-status">
                    <span class="popup-status-indicator ${statusClass}"></span>
                    <span>${safeStatus}</span>
                </div>
            </div>
        `;
    }

    formatStatus(status) {
        const statusMap = {
            'green': 'Green',
            'red': 'Red',
            'amber': 'Amber',
            'green-flash': 'Green Flash',
            'red-amber': 'Red/Amber',
            'amber-flash': 'Amber Flash',
            'dark': 'Dark',
            'unknown': 'Unknown'
        };
        return statusMap[status] || status;
    }

    updateStatus(topic, status) {
        const stopLine = this.stopLines[topic];
        if (!stopLine) return false;

        const previousStatus = this.topicStatus[topic];
        if (previousStatus === status) return false;

        this.topicStatus[topic] = status;

        // Update polyline color
        const color = this.statusColors[status] || this.statusColors['unknown'];
        stopLine.polyline.setStyle({ color: color });

        // Update popup content
        stopLine.polyline.setPopupContent(this.createPopupContent(topic, status));

        // Update traffic light markers
        for (const marker of stopLine.trafficLights) {
            marker.setIcon(this.createTrafficLightIcon(status));
            marker.setPopupContent(this.createPopupContent(topic, status));
        }

        return true;
    }

    getActiveCount() {
        return Object.values(this.topicStatus).filter(s => s !== 'unknown').length;
    }

    getTopicCount() {
        return Object.keys(this.stopLines).length;
    }

    fitToBounds() {
        const allCoords = [];
        for (const topic in this.stopLines) {
            const latLngs = this.stopLines[topic].polyline.getLatLngs();
            allCoords.push(...latLngs);
        }
        if (allCoords.length > 0) {
            this.map.fitBounds(L.latLngBounds(allCoords));
        }
    }
}

// Export for use in app.js
window.MapManager = MapManager;
