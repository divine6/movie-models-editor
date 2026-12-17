import * as THREE from "three";

import { projectAssetUrl } from "@/utils/projectAssets";
import { snapshotGltfMaterialBases } from "@/utils/three/gltfMaterials";

/**
 * +360° Car Visualizer（Three r68）展厅还原。
 * 实测：https://carvisualizer.plus360degrees.com/threejs/
 *
 * 目标站场景结构（r68，全部 scale=1，无 tonemapping / 无 fog / 无实时阴影）：
 * - garage：MeshBasicMaterial + garage.jpg（不参与光照，图集全亮 → 白柱 + 红带 + 蓝天窗）
 * - floor：MeshLambertMaterial + floor.jpg（Repeat 10,10），被正上方平行光打满（≈全亮）
 * - floor_shadow：MeshBasicMaterial + floorShadow.png（透明叠加的斜条纹阴影）
 * - car_shadow：MeshBasicMaterial + s01.png（车身接触影，rotY=45°）
 * - 灯光：DirectionalLight(0,1,0) intensity 1（正上方，不投影）+ 相机跟随 PointLight intensity 1
 * - 车漆：MeshPhongMaterial reflectivity 0.5 + 立方体 envMap（仅反射，不做背景）
 */
export const PLUS360_LOOK_ID = "plus360";

/** 目标站 r68：Phong reflectivity=0.5、specular #111111（暗高光）、shininess 60；PBR 近似值。
 * 关键点：
 * - r68 Phong 的 envMap 反射永远是「镜像级锐利」（不受 shininess 影响），
 *   而 PBR 的 roughness 同时控制漫反射与反射锐度 → 必须用 clearcoat 独立出这层锐利反射，
 *   才能还原 Phong「亮漆」的质感（清漆层 = 那层锐利反光）。
 * - Phong 反射无 Fresnel 衰减（介质 F0≈0.04 会偏弱），故 envMapIntensity 需补偿到 ~1.75。 */
export const PLUS360_ENV_INTENSITY = 1.75;
export const PLUS360_TONE_MAPPING = THREE.NoToneMapping;
export const PLUS360_TONE_MAPPING_EXPOSURE = 1;

const PLUS360_LOOK_ROUGHNESS = 0.13;
const PLUS360_ROUGH_BLEND = 0.6;
const PLUS360_CLEARCOAT = 1.0;
const PLUS360_CLEARCOAT_ROUGH = 0.02;

const SRC_MODEL_LENGTH = 866; // 目标车长（ferrari_body z 尺寸）
const SRC_MODEL_HEIGHT = 225; // 目标车高（ferrari_body y 尺寸）
const SRC_FLOOR_SIZE = 4136;
const SRC_GARAGE_SIZE = { x: 3666, y: 776, z: 3676 };
const ROOM_PAD = 1.0;

const CUBE_FACES = [
  "positiveX.jpg",
  "negativeX.jpg",
  "positiveY.jpg",
  "negativeY.jpg",
  "positiveZ.jpg",
  "negativeZ.jpg"
] as const;

export type Plus360Assets = {
  cube: THREE.CubeTexture;
  garageMap: THREE.Texture;
  floorMap: THREE.Texture;
  floorShadowMap: THREE.Texture;
  carShadowMap: THREE.Texture;
  garageGeometry: THREE.BufferGeometry;
};

export type Plus360LookRoot = THREE.Group & {
  userData: {
    isPlus360Look: true;
    isSelectionHelper: true;
    env: THREE.Group;
    sky: THREE.Mesh;
    floor: THREE.Mesh;
    floorShadow: THREE.Mesh;
    catcher: THREE.Mesh;
    contact: THREE.Mesh;
    dirLight: THREE.DirectionalLight;
    rimLight: THREE.DirectionalLight;
    hemiLight: THREE.HemisphereLight;
    pointLight: THREE.PointLight;
  };
};

let cachedAssets: Plus360Assets | null = null;
let loadPromise: Promise<Plus360Assets> | null = null;
let cachedPmrem: THREE.Texture | null = null;
/** 运镜时淡化清漆高光用的材质缓存，避免每帧 traverse CAD 高模 */
const plus360SpecMats: THREE.MeshPhysicalMaterial[] = [];
let plus360SpecMotion = 0;

export function plus360AssetUrl(file: string): string {
  return projectAssetUrl(`looks/plus360/${file}`);
}

function loadCubeTexture(urls: string[]): Promise<THREE.CubeTexture> {
  const loader = new THREE.CubeTextureLoader();
  return new Promise((resolve, reject) => {
    loader.load(
      urls,
      texture => {
        texture.colorSpace = THREE.SRGBColorSpace;
        resolve(texture);
      },
      undefined,
      reject
    );
  });
}

/** Three r68 JSONLoader formatVersion 3.1 → BufferGeometry */
export function parseLegacyThreeGeometry(json: {
  vertices?: number[];
  normals?: number[];
  uvs?: number[][];
  faces?: number[];
}): THREE.BufferGeometry {
  const vertices = json.vertices ?? [];
  const normals = json.normals ?? [];
  const uvLayer = json.uvs?.[0] ?? [];
  const faces = json.faces ?? [];
  const nUvLayers = json.uvs?.length ?? 0;

  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];

  const pushVert = (vi: number, uvi: number | null, ni: number | null) => {
    pos.push(vertices[vi * 3], vertices[vi * 3 + 1], vertices[vi * 3 + 2]);
    if (ni != null && normals.length >= (ni + 1) * 3) {
      nrm.push(normals[ni * 3], normals[ni * 3 + 1], normals[ni * 3 + 2]);
    } else {
      nrm.push(0, 1, 0);
    }
    if (uvi != null && uvLayer.length >= (uvi + 1) * 2) {
      uv.push(uvLayer[uvi * 2], uvLayer[uvi * 2 + 1]);
    } else {
      uv.push(0, 0);
    }
  };

  const bit = (value: number, position: number) => (value & (1 << position)) !== 0;
  let offset = 0;
  while (offset < faces.length) {
    const type = faces[offset++];
    const isQuad = bit(type, 0);
    const hasMaterial = bit(type, 1);
    const hasFaceUv = bit(type, 2);
    const hasFaceVertexUv = bit(type, 3);
    const hasFaceNormal = bit(type, 4);
    const hasFaceVertexNormal = bit(type, 5);
    const hasFaceColor = bit(type, 6);
    const hasFaceVertexColor = bit(type, 7);
    const vCount = isQuad ? 4 : 3;
    const vis: number[] = [];
    for (let i = 0; i < vCount; i++) vis.push(faces[offset++]);
    if (hasMaterial) offset++;
    if (hasFaceUv) offset += Math.max(nUvLayers, 1);
    const uvis: Array<number | null> = [null, null, null, null];
    if (hasFaceVertexUv) {
      const layers = Math.max(nUvLayers, 1);
      for (let layer = 0; layer < layers; layer++) {
        for (let i = 0; i < vCount; i++) {
          const idx = faces[offset++];
          if (layer === 0) uvis[i] = idx;
        }
      }
    }
    let faceN: number | null = null;
    if (hasFaceNormal) faceN = faces[offset++];
    const nis: Array<number | null> = [faceN, faceN, faceN, faceN];
    if (hasFaceVertexNormal) {
      for (let i = 0; i < vCount; i++) nis[i] = faces[offset++];
    }
    if (hasFaceColor) offset++;
    if (hasFaceVertexColor) offset += vCount;

    const emit = (a: number, b: number, c: number) => {
      pushVert(vis[a], uvis[a], nis[a]);
      pushVert(vis[b], uvis[b], nis[b]);
      pushVert(vis[c], uvis[c], nis[c]);
    };
    emit(0, 1, 2);
    if (isQuad) emit(0, 2, 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  return geo;
}

async function loadGarageGeometry(): Promise<THREE.BufferGeometry> {
  const res = await fetch(plus360AssetUrl("garage-model.js"));
  if (!res.ok) throw new Error(`garage-model.js ${res.status}`);
  const json = await res.json();
  return parseLegacyThreeGeometry(json);
}

export async function loadPlus360Assets(): Promise<Plus360Assets> {
  if (cachedAssets) {
    for (const tex of [
      cachedAssets.garageMap,
      cachedAssets.floorMap,
      cachedAssets.floorShadowMap,
      cachedAssets.carShadowMap
    ]) {
      if (tex.anisotropy < 16) {
        tex.anisotropy = 16;
        tex.needsUpdate = true;
      }
    }
    return cachedAssets;
  }
  if (!loadPromise) {
    loadPromise = (async () => {
      const texLoader = new THREE.TextureLoader();
      const [cube, garageMap, floorMap, floorShadowMap, carShadowMap, garageGeometry] = await Promise.all([
        loadCubeTexture(CUBE_FACES.map(plus360AssetUrl)),
        texLoader.loadAsync(plus360AssetUrl("garage.jpg")),
        texLoader.loadAsync(plus360AssetUrl("floor.jpg")),
        texLoader.loadAsync(plus360AssetUrl("floorShadow.png")),
        texLoader.loadAsync(plus360AssetUrl("s01.png")),
        loadGarageGeometry()
      ]);
      garageMap.colorSpace = THREE.SRGBColorSpace;
      garageMap.wrapS = garageMap.wrapT = THREE.ClampToEdgeWrapping;
      garageMap.anisotropy = 16;
      garageMap.generateMipmaps = true;
      garageMap.minFilter = THREE.LinearMipmapLinearFilter;
      garageMap.magFilter = THREE.LinearFilter;
      garageMap.needsUpdate = true;

      // r68 无色彩管理：floor.jpg 的原始值直接参与 Lambert 光照（不先转线性），
      // 输出再经 sRGB 编码，等价于「原始值 × 光强」。若用 SRGBColorSpace 会先转线性，
      // 导致被点亮的地板偏暗（实测 ~180 vs 目标 ~240）。故地板纹理按线性（NoColorSpace）处理。
      floorMap.colorSpace = THREE.NoColorSpace;
      floorMap.wrapS = floorMap.wrapT = THREE.RepeatWrapping;
      floorMap.repeat.set(10, 10);
      floorMap.anisotropy = 16;
      floorMap.generateMipmaps = true;
      floorMap.minFilter = THREE.LinearMipmapLinearFilter;
      floorMap.magFilter = THREE.LinearFilter;
      floorMap.needsUpdate = true;

      floorShadowMap.colorSpace = THREE.SRGBColorSpace;
      floorShadowMap.wrapS = floorShadowMap.wrapT = THREE.ClampToEdgeWrapping;
      floorShadowMap.anisotropy = 8;
      floorShadowMap.needsUpdate = true;

      carShadowMap.colorSpace = THREE.SRGBColorSpace;
      carShadowMap.wrapS = carShadowMap.wrapT = THREE.ClampToEdgeWrapping;
      carShadowMap.anisotropy = 8;
      carShadowMap.needsUpdate = true;

      cachedAssets = { cube, garageMap, floorMap, floorShadowMap, carShadowMap, garageGeometry };
      return cachedAssets;
    })().catch(err => {
      loadPromise = null;
      throw err;
    });
  }
  return loadPromise;
}

export function bakePlus360Pmrem(renderer: THREE.WebGLRenderer, cube: THREE.CubeTexture): THREE.Texture {
  if (cachedPmrem) return cachedPmrem;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileCubemapShader();
  cachedPmrem = pmrem.fromCubemap(cube).texture;
  pmrem.dispose();
  return cachedPmrem;
}

export function getPlus360Pmrem(): THREE.Texture | null {
  return cachedPmrem;
}

function markLookObject(obj: THREE.Object3D) {
  obj.userData.isPlus360Look = true;
  obj.userData.isSelectionHelper = true;
}

export function createPlus360LookGroup(assets: Plus360Assets): Plus360LookRoot {
  const root = new THREE.Group() as Plus360LookRoot;
  root.name = "Plus360Look";
  markLookObject(root);

  // 车库：MeshBasicMaterial（不参与光照），直接采样 garage.jpg 原始值（目标站 r68 无色彩管理）
  // 目标站 side=0（FrontSide）；但旧 JSONLoader 几何体转 BufferGeometry 后绕序可能反转，
  // 导致顶面（法线朝下、朝内的天花板）被当作背面剔除 → 顶部露黑。
  // 这里用 DoubleSide 保证朝内各面（墙体/天花板/天窗）都可见，与目标站观感一致。
  const skyMat = new THREE.MeshBasicMaterial({
    map: assets.garageMap,
    color: new THREE.Color(0xffffff),
    fog: false,
    toneMapped: false,
    side: THREE.DoubleSide
  });
  const sky = new THREE.Mesh(assets.garageGeometry, skyMat);
  sky.name = "plus360_garage";
  sky.frustumCulled = false;
  markLookObject(sky);

  // 地板：MeshLambertMaterial（目标站 r68 用 Lambert，被正上方平行光 + 点光打亮 → 比贴图原始值更亮）。
  // floor.jpg 本身暖米色（R>G>B≈5），但 NoColorSpace + 输出 sRGB 编码会压缩暖色差，
  // 使地板偏中性灰。用略暖的材质色补偿，恢复目标站的暖米色地板观感。
  const floorMat = new THREE.MeshLambertMaterial({
    map: assets.floorMap,
    color: new THREE.Color(0xfff6ec),
    fog: false,
    toneMapped: false
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(SRC_FLOOR_SIZE, SRC_FLOOR_SIZE, 4, 4), floorMat);
  floor.name = "plus360_floor";
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.002;
  floor.receiveShadow = true;
  floor.castShadow = false;
  floor.frustumCulled = false;
  markLookObject(floor);

  // 斜条纹阴影：MeshBasicMaterial 叠加 floorShadow.png（目标站 opacity=1，全亮）
  const shadowMat = new THREE.MeshBasicMaterial({
    map: assets.floorShadowMap,
    transparent: true,
    opacity: 1,
    depthWrite: false,
    depthTest: true,
    fog: false,
    toneMapped: false
  });
  const floorShadow = new THREE.Mesh(new THREE.PlaneGeometry(SRC_FLOOR_SIZE, SRC_FLOOR_SIZE, 4, 4), shadowMat);
  floorShadow.name = "plus360_floor_shadow";
  floorShadow.rotation.x = -Math.PI / 2;
  // 与地板拉开足够的高度差（env 会被缩放到 ~0.0064，0.004 的世界高度差仅 0.00003，几乎贴平
  // 会因深度精度丢失导致叠加层被剔除）。用较大局部高度，缩放后仍明显高于地板。
  floorShadow.position.y = 1.0;
  floorShadow.renderOrder = 1;
  floorShadow.receiveShadow = false;
  floorShadow.castShadow = false;
  floorShadow.frustumCulled = false;
  markLookObject(floorShadow);

  // 阴影承接面（保持存在以兼容诊断，但目标站无实时阴影，receiveShadow 关闭）
  const catcher = new THREE.Mesh(
    new THREE.PlaneGeometry(SRC_FLOOR_SIZE, SRC_FLOOR_SIZE, 1, 1),
    new THREE.ShadowMaterial({ opacity: 0, transparent: true, depthWrite: false, fog: false })
  );
  catcher.name = "plus360_shadow_catcher";
  catcher.rotation.x = -Math.PI / 2;
  catcher.position.y = 0.008;
  catcher.receiveShadow = false;
  catcher.castShadow = false;
  catcher.renderOrder = 2;
  catcher.frustumCulled = false;
  markLookObject(catcher);

  // 车身接触影：s01.png（目标站 car_shadow，rotY=45°，透明，不写深度）
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1, 1, 1),
    new THREE.MeshBasicMaterial({
      map: assets.carShadowMap,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false
    })
  );
  contact.name = "plus360_contact";
  contact.rotation.set(-Math.PI / 2, 0, Math.PI / 4);
  contact.position.y = 0.02;
  contact.receiveShadow = false;
  contact.castShadow = false;
  contact.renderOrder = 5;
  contact.frustumCulled = false;
  markLookObject(contact);

  const env = new THREE.Group();
  env.name = "plus360_env";
  markLookObject(env);
  env.add(sky, floor, floorShadow, catcher);

  // 主光：正上方平行光（目标站 DirectionalLight(0,1,0) intensity 1，不投影）
  // r68 intensity 1 ≈ 现代物理光照 π；但现代输出有 sRGB 编码会整体提亮，
  // 降为 π×0.85 使地板落在 ~200 暖米色而非 255 纯白（目标站地板 ~225-245）。
  const dirLight = new THREE.DirectionalLight(0xffffff, Math.PI * 0.85);
  dirLight.name = "plus360_dir";
  dirLight.castShadow = false;
  markLookObject(dirLight);

  const rimLight = new THREE.DirectionalLight(0xffffff, 0);
  rimLight.name = "plus360_rim";
  rimLight.castShadow = false;
  markLookObject(rimLight);

  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x222222, 0);
  hemiLight.name = "plus360_hemi";
  markLookObject(hemiLight);

  // 点光（目标站 PointLight intensity 1 ≈ 现代物理光照 π，distance 0、decay 0 无衰减）。
  // 实测目标站：点光位置 == 相机位置（每帧跟随相机），并非固定前侧补光。
  // 但本工程相机离地较近（高瘦柜体场景），点光对近处地板的 NdotL 可达 0.7~0.9，
  // 若用 π 会把地板过曝成纯白。降为 π×0.34：减少前侧均匀补光，让柜体正面暗部更深、
  // 反射亮部更突出，增强「深色漆面 + 亮反光」的层次对比。
  const pointLight = new THREE.PointLight(0xffffff, Math.PI * 0.42, 0, 0);
  pointLight.name = "plus360_point";
  pointLight.castShadow = false;
  markLookObject(pointLight);

  root.add(env, contact, dirLight, dirLight.target, rimLight, rimLight.target, hemiLight, pointLight);
  root.userData.isPlus360Look = true;
  root.userData.isSelectionHelper = true;
  root.userData.env = env;
  root.userData.sky = sky;
  root.userData.floor = floor;
  root.userData.floorShadow = floorShadow;
  root.userData.catcher = catcher;
  root.userData.contact = contact;
  root.userData.dirLight = dirLight;
  root.userData.rimLight = rimLight;
  root.userData.hemiLight = hemiLight;
  root.userData.pointLight = pointLight;
  return root;
}

/** 主光：右上倾斜直射 + 实时投影（阴影投向模型左侧），替代原本正上方的对称接触影 */
function placePlus360KeyLight(dirLight: THREE.DirectionalLight, center: THREE.Vector3, size: THREE.Vector3, groundY: number) {
  const lightHeight = Math.max(size.y * 2.5, 1.6);
  // 用户要求：阴影方向与之前相反 —— 光从另一侧（右上后方）倾斜，柜体阴影投向左侧。
  // tiltX 为负值让光靠右，阴影向左；tiltZ 负值让光靠后、阴影朝相机（下）。
  const tiltX = -0.7;
  const tiltZ = -0.25;
  dirLight.position.set(center.x - lightHeight * tiltX, groundY + lightHeight, center.z + lightHeight * tiltZ);
  dirLight.target.position.set(center.x, groundY, center.z);
  dirLight.target.updateMatrixWorld();
  dirLight.castShadow = true;
  // 倾斜后地板 NdotL≈0.80，放大强度补偿，避免地板比目标站暗（保持 ~230 暖米色）。
  dirLight.intensity = Math.PI * 1.25;
  // 阴影贴图与偏差（VSM 方差阴影 + 高斯模糊，边缘柔和）
  dirLight.shadow.mapSize.set(1024, 1024);
  dirLight.shadow.radius = 24;
  dirLight.shadow.blurSamples = 16;
  dirLight.shadow.bias = -0.0004;
  dirLight.shadow.normalBias = 0.05;
  const box = new THREE.Box3(
    new THREE.Vector3(center.x - size.x / 2, center.y - size.y / 2, center.z - size.z / 2),
    new THREE.Vector3(center.x + size.x / 2, center.y + size.y / 2, center.z + size.z / 2)
  );
  fitPlus360ShadowCamera(dirLight, box, groundY);
  return { dx: 0, dz: 0, lightHeight, horiz: 0 };
}

/** 贴合阴影相机到「模型 + 沿光方向投到地面的阴影」，充分利用阴影贴图分辨率 */
function fitPlus360ShadowCamera(light: THREE.DirectionalLight, modelBox: THREE.Box3, groundY: number) {
  if (!light.castShadow) return;

  const lightWorld = new THREE.Vector3();
  light.getWorldPosition(lightWorld);
  const targetWorld = new THREE.Vector3();
  light.target.getWorldPosition(targetWorld);
  const dir = new THREE.Vector3().subVectors(targetWorld, lightWorld);
  if (dir.lengthSq() < 1e-8) dir.set(0, -1, 0);
  dir.normalize();

  const box = modelBox.clone();
  if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(0, 1, 0), new THREE.Vector3(2, 2, 2));

  // 待覆盖点：模型 AABB 8 角 + 沿光方向投影到地面的阴影点
  const pts: THREE.Vector3[] = [];
  for (const px of [box.min.x, box.max.x]) {
    for (const py of [box.min.y, box.max.y]) {
      for (const pz of [box.min.z, box.max.z]) {
        pts.push(new THREE.Vector3(px, py, pz));
        if (Math.abs(dir.y) > 1e-4) {
          const t = (groundY - py) / dir.y;
          if (t > 0) {
            pts.push(new THREE.Vector3(px + dir.x * t, groundY, pz + dir.z * t));
          }
        }
      }
    }
  }

  const cam = light.shadow.camera as THREE.OrthographicCamera;
  const savedPos = cam.position.clone();
  const savedQuat = cam.quaternion.clone();
  cam.position.copy(lightWorld);
  cam.lookAt(targetWorld);
  cam.updateMatrixWorld(true);
  const inv = cam.matrixWorldInverse;

  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const p of pts) {
    const v = p.clone().applyMatrix4(inv);
    if (v.x < minX) minX = v.x;
    if (v.x > maxX) maxX = v.x;
    if (v.y < minY) minY = v.y;
    if (v.y > maxY) maxY = v.y;
    if (v.z < minZ) minZ = v.z;
    if (v.z > maxZ) maxZ = v.z;
  }
  cam.position.copy(savedPos);
  cam.quaternion.copy(savedQuat);
  cam.updateMatrixWorld(true);

  // 少量余量，覆盖动画过程中部件的位移
  const pad = 0.6;
  cam.left = minX - pad;
  cam.right = maxX + pad;
  cam.top = maxY + pad;
  cam.bottom = minY - pad;
  // 相机空间前方为 -Z；可见范围是 [-far, -near]
  cam.near = Math.max(0.05, -maxZ - 1);
  cam.far = -minZ + 1;
  cam.updateProjectionMatrix();
}

/** 车身接触影：s01.png 为对称软斑（用户反馈是「方块状」），已改由实时倾斜阴影替代，此处隐藏 */
function layoutPlus360ContactShadow(
  contact: THREE.Mesh,
  _center: THREE.Vector3,
  _size: THREE.Vector3,
  _groundY: number,
  _shadowShift: { dx: number; dz: number }
) {
  contact.visible = false;
}

export function layoutPlus360Look(root: Plus360LookRoot, modelBox: THREE.Box3, groundY: number) {
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  if (modelBox.isEmpty()) {
    size.set(2, 2, 2);
    center.set(0, 1, 0);
  } else {
    modelBox.getSize(size);
    modelBox.getCenter(center);
  }

  // 目标站比例：车库宽/车长 ≈ 3666/866 ≈ 4.23；车库高/车高 ≈ 776/225 ≈ 3.45。
  // 均匀缩放（避免柱体纵向拉伸）。关键：不要让「高度项」把车库拉得过宽，否则两侧柱子
  // 会跑到画外、模型在画面里小到看不清。改以「足迹项」为主，另加一个最小头顶空间约束，
  // 保证柜体（高瘦）既不会顶穿天花板，也不会让柱子出画。
  const footprint = Math.max(size.x, size.z, 0.01);
  const scaleFromCar = (footprint / SRC_MODEL_LENGTH) * ROOM_PAD;
  // 头顶空间：目标站 车高/库高 = 225/776 ≈ 0.29，即库高 ≈ 车高 × 3.45。
  // 高瘦柜体若用 3.45 会把宽度放大到柱子出画、柜体小到看不清；
  // 用 2.2 让柜体约占库高 45%，在「柜体足够大」与「露出更多墙体灰区」之间折中，
  // 同时把顶部黑天花板推出画外，顶部呈现目标站的暗灰墙体。
  const PLUS360_HEADROOM = 2.2;
  const scaleFromHeadroom = (size.y * PLUS360_HEADROOM) / SRC_GARAGE_SIZE.y;
  const scale = Math.max(scaleFromCar, scaleFromHeadroom);

  root.position.set(0, 0, 0);
  root.scale.set(1, 1, 1);

  const { env, contact, dirLight, rimLight, hemiLight, pointLight } = root.userData;
  env.position.set(center.x, groundY, center.z);
  env.scale.set(scale, scale, scale);

  const key = placePlus360KeyLight(dirLight, center, size, groundY);
  layoutPlus360ContactShadow(contact, center, size, groundY, key);

  // 点光：目标站每帧跟随相机（position == camera.position）。初始给一个
  // 相机同侧的高位位置，之后由 syncPlus360CameraLight 每帧覆盖为相机位置。
  pointLight.position.set(
    center.x + size.x * 0.1,
    groundY + size.y * 3.5,
    center.z + size.z * 3.5
  );

  const reach = Math.max(size.x, size.y, size.z, 1);
  rimLight.position.set(center.x - reach * 0.9, groundY + size.y * 1.15, center.z - reach * 0.7);
  rimLight.target.position.set(center.x, groundY + size.y * 0.55, center.z);
  rimLight.target.updateMatrixWorld();

  hemiLight.position.set(center.x, groundY + size.y, center.z);
}

/** Plus360：实时倾斜阴影（用户要求阴影投向模型右侧），启用 soft shadow map */
export function configurePlus360Shadows(
  root: Plus360LookRoot,
  renderer: THREE.WebGLRenderer,
  modelBox: THREE.Box3,
  groundY: number
) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  fitPlus360ShadowCamera(root.userData.dirLight, modelBox, groundY);
}

/** 目标站无雾 → 返回 null，调用方应移除场景雾 */
export function getPlus360FogRange(
  _root: Plus360LookRoot,
  _modelBox: THREE.Box3
): { near: number; far: number } | null {
  return null;
}

export function getPlus360OrbitLimits(root: Plus360LookRoot, modelBox: THREE.Box3) {
  const size = new THREE.Vector3();
  if (modelBox.isEmpty()) size.set(2, 2, 2);
  else modelBox.getSize(size);
  const halfW = (SRC_GARAGE_SIZE.x * Math.abs(root.userData.env.scale.x)) * 0.5;
  const halfD = (SRC_GARAGE_SIZE.z * Math.abs(root.userData.env.scale.z)) * 0.5;
  const inner = Math.min(halfW, halfD) * 0.72;
  const modelR = Math.max(size.x, size.z, size.y * 0.6, 0.5);
  return {
    minDistance: Math.max(modelR * 0.4, 0.35),
    maxDistance: Math.max(inner, modelR * 1.15)
  };
}

/** Plus360 镜头越界约束：把相机机位/注视点夹回车库内部（用户要求「镜头不要跑出房子外面」）。 */
export function clampPlus360CameraPose(
  root: Plus360LookRoot,
  position: THREE.Vector3,
  target: THREE.Vector3
): { position: THREE.Vector3; target: THREE.Vector3 } {
  const env = root.userData.env;
  const scale = Math.abs(env.scale.x) || 1;
  const cx = env.position.x;
  const cz = env.position.z;
  const groundY = env.position.y;
  const halfX = (SRC_GARAGE_SIZE.x * scale) * 0.5;
  const halfZ = (SRC_GARAGE_SIZE.z * scale) * 0.5;
  const ceilingY = groundY + SRC_GARAGE_SIZE.y * scale;

  // 留出墙厚/屋顶余量，避免镜头贴近墙面导致近裁剪穿模
  const wallPad = 0.55;
  const roofPad = 0.5;
  const floorPad = 0.05;

  const p = position.clone();
  p.x = THREE.MathUtils.clamp(p.x, cx - halfX + wallPad, cx + halfX - wallPad);
  p.z = THREE.MathUtils.clamp(p.z, cz - halfZ + wallPad, cz + halfZ - wallPad);
  p.y = THREE.MathUtils.clamp(p.y, groundY + floorPad, ceilingY - roofPad);

  const t = target.clone();
  t.x = THREE.MathUtils.clamp(t.x, cx - halfX + 0.2, cx + halfX - 0.2);
  t.z = THREE.MathUtils.clamp(t.z, cz - halfZ + 0.2, cz + halfZ - 0.2);
  t.y = THREE.MathUtils.clamp(t.y, groundY + 0.02, ceilingY - 0.4);

  return { position: p, target: t };
}

/** 相机构图：fov 50（目标站），机位约 0.4×车库高，3/4 视角，把红柱/天窗/地板纳入画面 */
export function framePlus360Camera(
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3,
  root: Plus360LookRoot,
  modelBox: THREE.Box3,
  groundY: number
) {
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  if (modelBox.isEmpty()) {
    size.set(2, 2, 2);
    center.set(0, 1, 0);
  } else {
    modelBox.getSize(size);
    modelBox.getCenter(center);
  }
  const garageH = SRC_GARAGE_SIZE.y * Math.abs(root.userData.env.scale.y);
  const garageW = SRC_GARAGE_SIZE.x * Math.abs(root.userData.env.scale.x);

  const plus360Fov = 50;
  if (Math.abs(camera.fov - plus360Fov) > 0.5) {
    camera.fov = plus360Fov;
    camera.updateProjectionMatrix();
  }
  // 目标站相机（实测首次加载）：position≈[197,208,967]、target=[0,50,0]、fov=50。
  // 相对车库：机位高 ≈ 208/776 ≈ 0.27×车库高，水平距离 ≈ 987/3666 ≈ 0.27×车库宽，
  // 注视点 ≈ 50/776 ≈ 0.064×车库高（近地面），即「略俯视 3/4 视角」（俯角≈9°）。
  // 严格按目标站比例：机位 0.27×库高、注视 0.064×库高。
  // 关键：方位角也必须对齐目标站（≈11.9° 偏 +x 的近正面视角）。若沿用现有相机的
  // 侧向方位，画面顶部会命中侧墙黑色图集区（而非灰顶），导致顶部露黑。
  const dist = garageW * 0.27;
  const camY = groundY + garageH * 0.27;
  const tgtY = groundY + garageH * 0.064;

  // 目标站方位：camera[203.7, 965.4] 相对 center → dir≈[0.2065, 0, 0.9784]
  const dir = new THREE.Vector3(0.2065, 0, 0.9784).normalize();

  camera.position.set(center.x + dir.x * dist, camY, center.z + dir.z * dist);
  target.set(center.x, tgtY, center.z);
}

/**
 * Plus360 点光跟随相机。
 * 真机运镜若每帧贴死相机，CAD 接缝上的镜面高光会跟着扫，看起来像 mesh 接缝在闪。
 * 用指数平滑拖一点尾巴，静止后仍贴回相机。大跳镜也只加速 lerp，绝不瞬移。
 */
export function syncPlus360CameraLight(
  root: Plus360LookRoot,
  camera: THREE.Camera,
  dtSec = 1 / 60,
  extraSmooth = false
) {
  const light = root.userData.pointLight;
  if (!light || !camera) return;
  const distSq = light.position.distanceToSquared(camera.position);
  const dist = Math.sqrt(distSq);
  const tau = extraSmooth ? (dist > 4 ? 0.12 : 0.34) : dist > 6 ? 0.1 : 0.07;
  const k = 1 - Math.exp(-Math.max(dtSec, 1 / 120) / tau);
  light.position.lerp(camera.position, k);
}

const PLUS360_CC_ROUGH_KEY = "__plus360CcRough";
const PLUS360_ENV_I_KEY = "__plus360EnvI";
const PLUS360_SPEC_I_KEY = "__plus360SpecI";

export function resetPlus360SpecCache() {
  plus360SpecMats.length = 0;
  plus360SpecMotion = 0;
}

export function getPlus360SpecDebug() {
  const mat = plus360SpecMats[0];
  return {
    count: plus360SpecMats.length,
    motion: Number(plus360SpecMotion.toFixed(3)),
    ccRough: mat ? Number(mat.clearcoatRoughness.toFixed(3)) : null,
    baseCcRough:
      mat && typeof mat.userData[PLUS360_CC_ROUGH_KEY] === "number"
        ? Number((mat.userData[PLUS360_CC_ROUGH_KEY] as number).toFixed(3))
        : null
  };
}

/**
 * 运镜时把清漆层略磨砂、压一点环境反射，避免 CAD 接缝里的锐利高光逐帧扫过像在闪。
 * 静止后 interpol 回 bind 时记下的原值，清晰度不变。
 */
export function syncPlus360MotionSpec(dtSec: number, moving: boolean) {
  if (!plus360SpecMats.length) return;
  const target = moving ? 1 : 0;
  const tau = moving ? 0.05 : 0.16;
  const k = 1 - Math.exp(-Math.max(dtSec, 1 / 120) / tau);
  plus360SpecMotion += (target - plus360SpecMotion) * k;
  if (!moving && plus360SpecMotion < 0.01) plus360SpecMotion = 0;
  const dull = plus360SpecMotion;
  for (const mat of plus360SpecMats) {
    const ud = mat.userData;
    const baseRough = typeof ud[PLUS360_CC_ROUGH_KEY] === "number" ? (ud[PLUS360_CC_ROUGH_KEY] as number) : mat.clearcoatRoughness;
    const baseEnv = typeof ud[PLUS360_ENV_I_KEY] === "number" ? (ud[PLUS360_ENV_I_KEY] as number) : mat.envMapIntensity;
    const baseSpec = typeof ud[PLUS360_SPEC_I_KEY] === "number" ? (ud[PLUS360_SPEC_I_KEY] as number) : mat.specularIntensity;
    mat.clearcoatRoughness = THREE.MathUtils.lerp(baseRough, Math.max(baseRough, 0.18), dull);
    mat.envMapIntensity = baseEnv * (1 - 0.2 * dull);
    mat.specularIntensity = Math.max(0.05, baseSpec * (1 - 0.14 * dull));
  }
}

export function bindPlus360ShadowCasters(root: THREE.Object3D) {
  // 模型投出实时阴影；不 receiveShadow，避免自投影产生块状斑
  root.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = false;
  });
}

type Plus360AoPass = {
  enabled: boolean;
  blendIntensity: number;
  gtaoMaterial: { needsUpdate: boolean };
  updateGtaoMaterial: (params: {
    distanceFallOff: number;
    radius: number;
    scale: number;
    screenSpaceRadius: boolean;
  }) => void;
};

export function applyPlus360Ao(_pass: Plus360AoPass | null | undefined) {
  // 目标站无 AO，此处保留空实现
}

function upgradeToPhysical(mat: THREE.MeshStandardMaterial, mesh: THREE.Mesh): THREE.MeshPhysicalMaterial {
  if ((mat as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
    return mat as THREE.MeshPhysicalMaterial;
  }
  let phys = mat.userData.__plus360Physical as THREE.MeshPhysicalMaterial | undefined;
  if (!phys || !phys.isMeshPhysicalMaterial) {
    phys = new THREE.MeshPhysicalMaterial();
    if ((mat as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
      phys.copy(mat as THREE.MeshPhysicalMaterial);
    } else {
      // MeshPhysicalMaterial.copy 会读取 source.clearcoatNormalScale 等物理材质专有字段，
      // 传 MeshStandardMaterial（glTF/内置立方体等常规模型）会抛
      // "Cannot read properties of undefined (reading 'x')"，并让整次场景应用失败。
      THREE.MeshStandardMaterial.prototype.copy.call(phys, mat);
    }
    phys.userData = { ...mat.userData };
    mat.userData.__plus360Physical = phys;
  }
  if (Array.isArray(mesh.material)) {
    const idx = mesh.material.indexOf(mat);
    if (idx >= 0) mesh.material[idx] = phys;
  } else if (mesh.material === mat) {
    mesh.material = phys;
  }
  return phys;
}

type Plus360MaterialRole = "panel" | "frame" | "base" | "vent" | "detail" | "lit";

function resolvePlus360Role(mesh: THREE.Mesh, mat: THREE.MeshPhysicalMaterial): Plus360MaterialRole {
  const key = `${mesh.name || ""} ${mat.name || ""}`.toLowerCase();
  if (mat.emissive && mat.emissive.getHex() !== 0) return "lit";
  if (/base|foot|pedestal|bottom|chassis|stand/.test(key)) return "base";
  if (/grille|grid|vent|perfor|hole/.test(key)) return "vent";
  if (/frame|border|trim|edge|bezel/.test(key)) return "frame";
  if (/button|knob|lamp|led|handle|ring|bolt|screw/.test(key)) return "detail";
  if (/door|panel|body|shell|cabinet|clb/.test(key)) return "panel";
  const lum = mat.color ? mat.color.r * 0.2126 + mat.color.g * 0.7152 + mat.color.b * 0.0722 : 0.5;
  if (lum > 0.7) return "panel";
  if (lum < 0.22) return "base";
  return "frame";
}

/** MixOperation 车漆：立方体反射 + 清漆。退出展厅后由 applyEnv 恢复。 */
export function bindPlus360ModelIbl(
  root: THREE.Object3D,
  envTex: THREE.Texture | null,
  intensity = PLUS360_ENV_INTENSITY,
  cubeTex?: THREE.CubeTexture | null
) {
  const envI = Math.max(0, intensity);
  const reflectionMap = cubeTex ?? envTex;
  root.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      if (!std.isMeshStandardMaterial && !(std as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) continue;
      snapshotGltfMaterialBases(std);
      const pbr = upgradeToPhysical(std, mesh);
      snapshotGltfMaterialBases(pbr);
      const ud = pbr.userData;
      if (reflectionMap && pbr.envMap !== reflectionMap) {
        pbr.envMap = reflectionMap;
        ud.__boundSceneEnvMap = true;
      }
      const baseEnv =
        typeof ud.__baseEnvMapIntensity === "number" && ud.__baseEnvMapIntensity > 0
          ? ud.__baseEnvMapIntensity
          : 1;
      pbr.envMapIntensity = baseEnv * envI;
      const baseRough = typeof ud.__baseRoughness === "number" ? ud.__baseRoughness : pbr.roughness;
      const baseMetal = typeof ud.__baseMetalness === "number" ? ud.__baseMetalness : pbr.metalness;
      const baseCc = typeof ud.__baseClearcoat === "number" ? ud.__baseClearcoat : 0;
      const baseCcRough = typeof ud.__baseClearcoatRoughness === "number" ? ud.__baseClearcoatRoughness : 0;
      const baseSpec =
        typeof ud.__baseSpecularIntensity === "number" ? (ud.__baseSpecularIntensity as number) : pbr.specularIntensity;
      const role = resolvePlus360Role(mesh, pbr);
      let roughMul = 1;
      let clearcoat = PLUS360_CLEARCOAT;
      let clearcoatRough = PLUS360_CLEARCOAT_ROUGH;
      let specMul = 1;
      let envMul = 1;
      // 目标站车漆为 MeshPhongMaterial：specular #111111（暗高光）、shininess 60（面板）
      // reflectivity 0.5。r68 Phong 的 envMap 反射锐利无模糊 → 用 clearcoat（清漆层）还原这层锐利反光。
      if (role === "panel") {
        roughMul = 1.0;
        clearcoat = 1.0;
        clearcoatRough = 0.02;
        specMul = 1.45;
      } else if (role === "frame") {
        roughMul = 1.05;
        clearcoat = 0.9;
        clearcoatRough = 0.04;
        specMul = 1.2;
      } else if (role === "base") {
        roughMul = 1.5;
        clearcoat = 0.25;
        clearcoatRough = 0.3;
        envMul = 0.7;
        specMul = 0.65;
      } else if (role === "vent") {
        roughMul = 1.4;
        clearcoat = 0.3;
        clearcoatRough = 0.3;
        envMul = 0.8;
        specMul = 0.65;
      } else if (role === "detail") {
        roughMul = 0.85;
        clearcoat = 0.8;
        clearcoatRough = 0.04;
        specMul = 1.3;
      } else if (role === "lit") {
        roughMul = 0.95;
        clearcoat = 0.7;
        clearcoatRough = 0.06;
        specMul = 1.3;
      }
      pbr.roughness = THREE.MathUtils.clamp(
        THREE.MathUtils.lerp(baseRough, PLUS360_LOOK_ROUGHNESS * roughMul, PLUS360_ROUGH_BLEND),
        0.02,
        1
      );
      // 目标站为 Phong 车漆（无金属度概念 → 介质/漆面：白色反射 + 本体色漫反射）。
      // 柜体 GLB 原始材质多为金属（metalness≈1），会呈现「裸金属」质感；
      // 强降为 ~0.05 介质，让反射变白、漫反射显色，还原「烤漆」质感。
      pbr.metalness = THREE.MathUtils.lerp(baseMetal, 0.05, 0.9);
      pbr.clearcoat = THREE.MathUtils.lerp(baseCc, clearcoat, 0.85);
      pbr.clearcoatRoughness = THREE.MathUtils.lerp(baseCcRough, clearcoatRough, 0.85);
      pbr.specularIntensity = Math.max(0.05, baseSpec * specMul);
      pbr.envMapIntensity *= envMul;
      const udMotion = pbr.userData;
      udMotion[PLUS360_CC_ROUGH_KEY] = pbr.clearcoatRoughness;
      udMotion[PLUS360_ENV_I_KEY] = pbr.envMapIntensity;
      udMotion[PLUS360_SPEC_I_KEY] = pbr.specularIntensity;
      if (!plus360SpecMats.includes(pbr)) plus360SpecMats.push(pbr);
      if (!pbr.transparent && pbr.depthWrite !== false) {
        let h = 0;
        const s = mesh.name || mesh.uuid;
        for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
        const k = (Math.abs(h) % 5) - 2;
        pbr.polygonOffset = true;
        pbr.polygonOffsetFactor = k * 0.2;
        pbr.polygonOffsetUnits = k;
      }
      if (typeof ud.__baseColorHex === "string" && pbr.color) {
        const c = new THREE.Color(ud.__baseColorHex as string);
        const lum = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
        // 目标站为深色烤漆（车身 #990000，lum≈0.13）：深色底才能凸显镜面反射与高光的层次。
        // 柜体原始面板多为浅灰白（#e2dee3 等，lum≈0.87），反射被亮底淹没 → 适度加深到中灰，
        // 保留灰系色相，仅压亮度。目标 0.58 折中：既保留烤漆层次感，又不至于过暗。
        if ((role === "panel" || role === "frame") && lum > 0.58) {
          const targetLum = 0.58;
          c.multiplyScalar(targetLum / lum);
        } else if (lum > 0.78) {
          c.multiplyScalar(0.98);
          c.lerp(new THREE.Color(0xffffff), 0.16);
        }
        pbr.color.copy(c);
      }
      // 只增强展厅灯/车库自发光。产品 GLB 里未设置「高亮」的管子/PACK
      // 若被整体抬升，会看起来像编辑器高亮（Test.md：未设置的效果必须隐藏）。
      const meshName = String(mesh.name || "").toLowerCase();
      if (
        pbr.emissive &&
        pbr.emissive.getHex() !== 0 &&
        (meshName.startsWith("plus360_") || meshName.includes("garage"))
      ) {
        const baseE = typeof ud.__baseEmissiveIntensity === "number" ? ud.__baseEmissiveIntensity : pbr.emissiveIntensity;
        pbr.emissiveIntensity = Math.max(baseE, 1) * 1.35;
      }
      pbr.needsUpdate = true;
    }
  });
}

export function disposePlus360LookGroup(root: THREE.Group | null) {
  resetPlus360SpecCache();
  if (!root) return;
  root.removeFromParent();
  root.traverse(obj => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.geometry && mesh.name !== "plus360_garage") mesh.geometry.dispose();
    const mat = mesh.material;
    if (Array.isArray(mat)) mat.forEach(m => m.dispose());
    else mat?.dispose();
  });
}
