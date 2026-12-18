declare module "*.css";
declare module "*.jpg";
declare module "*.png";
declare module "*.glb" {
  const url: string;
  export default url;
}
declare module "*.mp3" {
  const url: string;
  export default url;
}
