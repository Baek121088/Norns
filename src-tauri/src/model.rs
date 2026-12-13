use serde::{Deserialize, Serialize};

pub const NORNS_FORMAT_TAG: &str = "norns-board";
pub const NORNS_FORMAT_VERSION: u32 = 1;

/// Metadata header written inside every `.norns` project file.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoardManifest {
    pub format: String,
    pub version: u32,
    pub app_version: String,
    pub title: String,
    pub asset_count: usize,
    pub node_count: usize,
}

/// Complete serializable board state saved as `board.json` inside `.norns`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardDocument {
    pub title: String,
    pub camera: CameraState,
    pub snap: SnapSettings,
    pub nodes: Vec<NodeItem>,
    pub edges: Vec<EdgeItem>,
    pub strokes: Vec<StrokeItem>,
    #[serde(default = "default_next_z")]
    pub next_z: i64,
}

fn default_next_z() -> i64 {
    1
}

impl Default for BoardDocument {
    fn default() -> Self {
        Self {
            title: "Untitled Board".to_string(),
            camera: CameraState::default(),
            snap: SnapSettings::default(),
            nodes: Vec::new(),
            edges: Vec::new(),
            strokes: Vec::new(),
            next_z: 1,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CameraState {
    pub x: f64,
    pub y: f64,
    pub zoom: f64,
}

impl Default for CameraState {
    fn default() -> Self {
        Self {
            x: 0.0,
            y: 0.0,
            zoom: 1.0,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapSettings {
    pub grid_enabled: bool,
    pub smart_enabled: bool,
    pub show_grid: bool,
    pub grid_size: f64,
}

impl Default for SnapSettings {
    fn default() -> Self {
        Self {
            grid_enabled: false,
            smart_enabled: true,
            show_grid: true,
            grid_size: 32.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeItem {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub z: i64,
    #[serde(default)]
    pub locked: bool,
    #[serde(default = "default_true")]
    pub visible: bool,
    #[serde(default = "default_blend_mode")]
    pub blend_mode: String,
    #[serde(default = "default_one")]
    pub layer_opacity: f64,
    #[serde(default)]
    pub title: String,
    pub data: NodeData,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DrawingLayerMeta {
    pub id: String,
    pub name: String,
    #[serde(default = "default_true")]
    pub visible: bool,
    #[serde(default = "default_one")]
    pub opacity: f64,
    pub asset_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum NodeData {
    #[serde(rename_all = "camelCase")]
    Image {
        asset_id: String,
        original_name: String,
        mime: String,
        natural_w: u32,
        natural_h: u32,
        #[serde(default = "default_one")]
        opacity: f64,
        #[serde(default)]
        flip_x: bool,
        #[serde(default)]
        flip_y: bool,
        #[serde(default)]
        grayscale: bool,
        #[serde(default)]
        show_caption: bool,
    },
    #[serde(rename_all = "camelCase")]
    Gif {
        asset_id: String,
        original_name: String,
        mime: String,
        natural_w: u32,
        natural_h: u32,
        #[serde(default = "default_one")]
        opacity: f64,
        #[serde(default)]
        flip_x: bool,
        #[serde(default)]
        flip_y: bool,
        #[serde(default)]
        grayscale: bool,
        #[serde(default)]
        paused: bool,
        #[serde(default)]
        show_caption: bool,
    },
    #[serde(rename_all = "camelCase")]
    Video {
        asset_id: String,
        original_name: String,
        mime: String,
        natural_w: u32,
        natural_h: u32,
        #[serde(default)]
        duration_sec: f64,
        #[serde(default = "default_fps")]
        fps: f64,
        #[serde(default = "default_one")]
        playback_rate: f64,
        #[serde(default = "default_true")]
        loop_enabled: bool,
        #[serde(default = "default_true")]
        muted: bool,
        #[serde(default = "default_one")]
        opacity: f64,
        #[serde(default)]
        flip_x: bool,
        #[serde(default)]
        grayscale: bool,
    },
    #[serde(rename_all = "camelCase")]
    Text {
        content: String,
        #[serde(default = "default_font_size")]
        font_size: f64,
        #[serde(default = "default_line_height")]
        line_height: f64,
        #[serde(default = "default_align")]
        align: String,
        #[serde(default = "default_ink")]
        color: String,
        #[serde(default = "default_surface_fill")]
        fill: String,
        #[serde(default)]
        transparent_bg: bool,
    },
    #[serde(rename_all = "camelCase")]
    Textbox {
        content: String,
        #[serde(default = "default_textbox_font_size")]
        font_size: f64,
        #[serde(default = "default_line_height")]
        line_height: f64,
        #[serde(default = "default_align")]
        align: String,
        #[serde(default = "default_ink")]
        color: String,
        #[serde(default)]
        bold: bool,
    },
    #[serde(rename_all = "camelCase")]
    Shape {
        shape_kind: String,
        #[serde(default = "default_shape_fill")]
        fill: String,
        #[serde(default = "default_ink")]
        stroke: String,
        #[serde(default = "default_stroke_width")]
        stroke_width: f64,
        #[serde(default = "default_one")]
        opacity: f64,
        #[serde(default)]
        label: String,
    },
    #[serde(rename_all = "camelCase")]
    Frame {
        label: String,
        #[serde(default)]
        note: String,
        #[serde(default = "default_frame_accent")]
        accent: String,
    },
    #[serde(rename_all = "camelCase")]
    Drawing {
        asset_id: String,
        #[serde(default = "default_canvas_w")]
        canvas_w: u32,
        #[serde(default = "default_canvas_h")]
        canvas_h: u32,
        #[serde(default = "default_paper_bg")]
        paper_bg: String,
        #[serde(default)]
        layers: Vec<DrawingLayerMeta>,
        #[serde(default = "default_one")]
        opacity: f64,
        #[serde(default)]
        flip_x: bool,
        #[serde(default)]
        flip_y: bool,
        #[serde(default)]
        grayscale: bool,
        #[serde(default)]
        show_caption: bool,
    },
}

fn default_one() -> f64 {
    1.0
}
fn default_true() -> bool {
    true
}
fn default_fps() -> f64 {
    24.0
}
fn default_font_size() -> f64 {
    14.0
}
fn default_textbox_font_size() -> f64 {
    24.0
}
fn default_line_height() -> f64 {
    1.6
}
fn default_blend_mode() -> String {
    "normal".to_string()
}
fn default_align() -> String {
    "left".to_string()
}
fn default_ink() -> String {
    "#EAECEF".to_string()
}
fn default_surface_fill() -> String {
    "#22242A".to_string()
}
fn default_shape_fill() -> String {
    "transparent".to_string()
}
fn default_stroke_width() -> f64 {
    2.0
}
fn default_frame_accent() -> String {
    "#5B8DEF".to_string()
}
fn default_canvas_w() -> u32 {
    1280
}
fn default_canvas_h() -> u32 {
    720
}
fn default_paper_bg() -> String {
    "#1E2028".to_string()
}

impl NodeData {
    /// Returns all media `asset_id`s referenced by this node (including drawing layers).
    pub fn asset_ids(&self) -> Vec<&str> {
        match self {
            NodeData::Image { asset_id, .. }
            | NodeData::Gif { asset_id, .. }
            | NodeData::Video { asset_id, .. } => vec![asset_id.as_str()],
            NodeData::Drawing {
                asset_id, layers, ..
            } => {
                let mut ids = Vec::with_capacity(1 + layers.len());
                if !asset_id.is_empty() {
                    ids.push(asset_id.as_str());
                }
                for layer in layers {
                    if !layer.asset_id.is_empty() {
                        ids.push(layer.asset_id.as_str());
                    }
                }
                ids
            }
            NodeData::Text { .. }
            | NodeData::Textbox { .. }
            | NodeData::Shape { .. } | NodeData::Frame { .. } => Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EdgeItem {
    pub id: String,
    pub from_node: String,
    pub from_port: String,
    pub to_node: String,
    pub to_port: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub dashed: bool,
    #[serde(default = "default_true")]
    pub arrow: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct StrokePoint {
    pub x: f64,
    pub y: f64,
    #[serde(default = "default_pressure")]
    pub p: f64,
}

fn default_pressure() -> f64 {
    0.5
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StrokeItem {
    pub id: String,
    pub tool: String,
    pub color: String,
    pub width: f64,
    #[serde(default = "default_one")]
    pub opacity: f64,
    pub points: Vec<StrokePoint>,
}

/// Metadata returned to the frontend when a media file is imported into the vault.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedMedia {
    pub asset_id: String,
    pub kind: String,
    pub original_name: String,
    pub mime: String,
    pub natural_w: u32,
    pub natural_h: u32,
    pub duration_sec: f64,
    pub fps: f64,
    pub byte_size: u64,
}

/// Summary returned after saving a `.norns` project file.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSummary {
    pub path: String,
    pub asset_count: usize,
    pub byte_size: u64,
}

/// Payload returned when loading a `.norns` project file.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedBoard {
    pub path: String,
    pub document: BoardDocument,
    pub asset_count: usize,
}
