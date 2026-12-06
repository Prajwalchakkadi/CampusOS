
import { FaceLandmarker, FilesetResolver } from "./mediapipe/vision_bundle.mjs";
const video=document.getElementById("preview");
const overlay=document.getElementById("overlay");
const ctx=overlay.getContext("2d");
const mpOverlay=document.getElementById("mpOverlay");
const mpCtx=mpOverlay.getContext("2d");
const consent=document.getElementById("consent");
const start=document.getElementById("start");
const stop=document.getElementById("stop");
const status=document.getElementById("status");
const result=document.getElementById("result");
const tracking=document.getElementById("tracking");
const mpStatus=document.getElementById("mpStatus");

let stream=null;
let timer=null;
let busy=false;

let faceLandmarker=null;
let mpTimer=null;
let lastVideoTime=-1;

async function initializeMediaPipe(){
  if(faceLandmarker)return;

  mpStatus.textContent="MediaPipe: Loading local Face Landmarker model...";

  const vision=await FilesetResolver.forVisionTasks("./mediapipe/wasm");

  faceLandmarker=await FaceLandmarker.createFromOptions(vision,{
    baseOptions:{
      modelAssetPath:"./mediapipe/face_landmarker.task",
      delegate:"CPU"
    },
    runningMode:"VIDEO",
    numFaces:1,
    outputFaceBlendshapes:true
  });

  mpStatus.textContent="MediaPipe: Face Landmarker ready.";
}

function detectMediaPipeFrame(){
  if(!stream || !faceLandmarker || video.readyState<2)return;
  if(video.currentTime===lastVideoTime)return;

  try{
    lastVideoTime=video.currentTime;

    const timestamp=performance.now();
    const detection=faceLandmarker.detectForVideo(video,timestamp);

    mpOverlay.width=video.videoWidth;
    mpOverlay.height=video.videoHeight;
    mpCtx.clearRect(0,0,mpOverlay.width,mpOverlay.height);

    const faces=detection.faceLandmarks || [];

    for(const face of faces){
      mpCtx.fillStyle="#00d9ff";

      for(const point of face){
        mpCtx.beginPath();
        mpCtx.arc(
          point.x*mpOverlay.width,
          point.y*mpOverlay.height,
          1.3,
          0,
          Math.PI*2
        );
        mpCtx.fill();
      }
    }

    if(faces.length){
      const categories=detection.faceBlendshapes?.[0]?.categories || [];
      const left=categories.find(item=>item.categoryName==="eyeBlinkLeft");
      const right=categories.find(item=>item.categoryName==="eyeBlinkRight");

      mpStatus.textContent=
        "MediaPipe: "+faces.length+" face(s), "+faces[0].length+
        " landmarks | Left eye blink: "+(left?left.score.toFixed(2):"N/A")+
        " | Right eye blink: "+(right?right.score.toFixed(2):"N/A");
    }else{
      mpStatus.textContent="MediaPipe: No face landmarks detected.";
    }
  }catch(error){
    mpStatus.textContent="MediaPipe detection error: "+error.message;
  }
}

async function detectFrame(){
  if(!stream || busy || video.readyState<2)return;
  busy=true;

  try{
    const canvas=document.createElement("canvas");
    const scale=Math.min(1,640/video.videoWidth);
    canvas.width=Math.round(video.videoWidth*scale);
    canvas.height=Math.round(video.videoHeight*scale);

    const frameContext=canvas.getContext("2d");
    frameContext.drawImage(video,0,0,canvas.width,canvas.height);

    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",0.65));
    if(!blob)throw new Error("JPEG encoding failed");

    const response=await fetch("/detect",{
      method:"POST",
      headers:{"Content-Type":"image/jpeg"},
      body:blob,
      cache:"no-store"
    });

    const data=await response.json();
    if(!response.ok)throw new Error(data.error || "Detection request failed");

    overlay.width=video.videoWidth;
    overlay.height=video.videoHeight;
    ctx.clearRect(0,0,overlay.width,overlay.height);

    for(const face of data.faces){
      const [x,y,w,h]=face.box;
      const sx=overlay.width/canvas.width;
      const sy=overlay.height/canvas.height;

      ctx.strokeStyle="#00ff88";
      ctx.lineWidth=4;
      ctx.strokeRect(x*sx,y*sy,w*sx,h*sy);

      // Draw the five YuNet facial landmark points.
      if(Array.isArray(face.landmarks)){
        ctx.fillStyle="#ffcc00";
        for(const point of face.landmarks){
          const [lx,ly]=point;
          ctx.beginPath();
          ctx.arc(lx*sx,ly*sy,4,0,Math.PI*2);
          ctx.fill();
        }
      }
      ctx.font="16px Arial";
      ctx.fillStyle="#00ff88";
      ctx.fillText("Track #"+face.track_id,x*sx,Math.max(18,y*sy-8));
    }

    result.textContent=
      "Faces detected: "+data.face_count+
      " | Identity checked: NO"+
      " | Liveness verified: NO";

    tracking.textContent=data.faces.length
      ? data.faces.map(face =>
          "Track #"+face.track_id+
          " | Frames observed: "+face.frames_observed+
          " | Movement: "+face.motion_pixels+" px"+
          " | Missed frames: "+face.missed_frames
        ).join(" || ")
      : "No active face tracks.";

    status.textContent="YuNet detection running. Frames are not saved.";
  }catch(error){
    status.textContent="Detection error: "+error.message;
  }finally{
    busy=false;
  }
}

start.addEventListener("click",async()=>{
  if(!consent.checked){
    status.textContent="Please confirm consent first.";
    return;
  }

  if(!navigator.mediaDevices?.getUserMedia){
    status.textContent="Browser camera API unavailable.";
    return;
  }

  try{
    stream=await navigator.mediaDevices.getUserMedia({
      audio:false,
      video:{facingMode:"user",width:{ideal:640},height:{ideal:480}}
    });

    video.srcObject=stream;
    await video.play();

    try{
      await initializeMediaPipe();
      mpTimer=setInterval(detectMediaPipeFrame,150);
      detectMediaPipeFrame();
    }catch(mpError){
      mpStatus.textContent="MediaPipe initialization failed: "+mpError.message;
    }

    start.disabled=true;
    stop.disabled=false;
    status.textContent="Camera started. Initializing YuNet...";
    timer=setInterval(detectFrame,1000);
    detectFrame();
  }catch(error){
    status.textContent="Camera error: "+error.name;
    stopCamera();
  }
});

function stopCamera(){
  if(timer!==null)clearInterval(timer);
  timer=null;

  if(mpTimer!==null)clearInterval(mpTimer);
  mpTimer=null;
  lastVideoTime=-1;
  mpCtx.clearRect(0,0,mpOverlay.width,mpOverlay.height);
  mpStatus.textContent="MediaPipe: Camera stopped.";

  if(stream)stream.getTracks().forEach(track=>track.stop());
  stream=null;
  video.srcObject=null;

  ctx.clearRect(0,0,overlay.width,overlay.height);
  start.disabled=false;
  stop.disabled=true;
  result.textContent="Face detection stopped.";
  tracking.textContent="Temporal tracking stopped.";
  status.textContent="Camera stopped. No frames were saved.";
}

stop.addEventListener("click",stopCamera);
window.addEventListener("pagehide",stopCamera);
