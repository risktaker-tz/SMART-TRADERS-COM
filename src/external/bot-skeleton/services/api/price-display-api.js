import { generateDerivApiInstance } from './appId';

class PriceDisplayAPI {
    api;
    time_interval = null;

    onsocketclose() {
        this.reconnectIfNotConnected();
    }

    init = async (force_create_connection = false) => {
        if (!this.api || force_create_connection) {
            if (this.api?.connection) {
                this.api.disconnect();
                this.api.connection.removeEventListener('close', this.onsocketclose.bind(this));
            }
            this.api = await generateDerivApiInstance();
            this.api?.connection.addEventListener('close', this.onsocketclose.bind(this));

            // Keep connection alive with periodic time requests
            this.getTime();
        }
        this.getTime();
    };

    getTime() {
        if (!this.time_interval && this.api) {
            this.time_interval = setInterval(() => {
                if (this.api) {
                    this.api.send({ time: 1 });
                }
            }, 30000);
        }
    }

    reconnectIfNotConnected = () => {
        if (this.api?.connection?.readyState && this.api?.connection?.readyState > 1) {
            this.init(true);
        }
    };
}

const price_display_api = new PriceDisplayAPI();

export default price_display_api;

