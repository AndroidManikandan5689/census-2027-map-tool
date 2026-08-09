# Census Map Tool

A comprehensive web application for visualizing and analyzing Tamil Nadu 2027 Census Data on an interactive map.

## Features

- **Interactive Map**: Explore Tamil Nadu at different administrative levels (State, District, Taluk, Village).
- **2027 Census Data**: Visualizes 2027 Census statistics including population, literacy, and demographics.
- **Layer Control**: Toggle between different administrative layers to view specific regional data.
- **Custom Styling**: Toggle Tamil and English labels, adjust opacity for better visualization.
- **Responsive Design**: Built with Next.js and Tailwind CSS for a seamless experience on desktop and mobile.

## Live Demo

[https://chozhanaaduapps-81d6a.web.app/](https://chozhanaaduapps-81d6a.web.app/)

## Screenshots

### Main Dashboard
![Main Dashboard](screenshots/census_map_dashboard.png)

### Taluk Level View
![Taluk View](screenshots/census_map_taluk.png)

### Village Level View
![Village View](screenshots/census_map_village.png)

### Layer Control
![Layer Control](screenshots/census_map_layers.png)

## Installation

1.  **Clone the repository**
    ```bash
    git clone <repository-url>
    cd census-map-tool
    ```

2.  **Install dependencies**
    ```bash
    npm install
    # or
    yarn install
    ```

3.  **Run the development server**
    ```bash
    npm run dev
    # or
    yarn dev
    ```

    The application will be available at `http://localhost:3000`.

## Configuration

No specific configuration is required to run the app. All data is bundled within the application.

## Technology Stack

- **Framework**: [Next.js 16.3.0](https://nextjs.org/)
- **Styling**: [Tailwind CSS](https://tailwindcss.com/)
- **Mapping**: React Leaflet with custom GeoJSON layers for Tamil Nadu administrative boundaries.
- **State Management**: React Hooks.

## Contributing

Contributions are welcome! Please feel free to open an issue or submit a pull request.

## License

ISC
