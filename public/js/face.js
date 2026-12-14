let modelsPromise;

function loadModels() {
  modelsPromise ??= (async () => {
    if (!window.faceapi) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '/vendor/face-api/face-api.js';
        script.onload = resolve;
        script.onerror = () => reject(new Error('Could not load face recognition.'));
        document.head.append(script);
      });
    }
    await faceapi.tf.ready();
    await Promise.all([
      faceapi.nets.ssdMobilenetv1.loadFromUri('/models'),
      faceapi.nets.faceLandmark68Net.loadFromUri('/models'),
      faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
    ]);
  })().catch((error) => {
    modelsPromise = undefined;
    throw error;
  });
  return modelsPromise;
}

async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('The camera only works on http://localhost or an HTTPS address.');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
    });
  } catch (error) {
    throw new Error({
      NotAllowedError: 'Allow camera access in your browser and try again.',
      NotFoundError: 'No camera was found on this device.',
      NotReadableError: 'The camera is being used by another program.',
    }[error.name] ?? 'Could not open the camera.');
  }
}

async function analyzeFrame(image) {
  const faces = await faceapi
    .detectAllFaces(image, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.6 }))
    .withFaceLandmarks()
    .withFaceDescriptors();
  if (faces.length === 0) return { guidance: 'Place your face in front of the camera.' };
  if (faces.length > 1) return { guidance: 'Only one person should be in the picture.' };
  const { detection, descriptor } = faces[0];
  if (detection.box.width < detection.imageWidth * 0.18) return { guidance: 'Move closer to the camera.' };
  return { descriptor: Array.from(descriptor) };
}

export async function captureFace(count = 1) {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-label', 'Face capture');
  dialog.innerHTML = `<div>
    <h2>Look at the camera</h2>
    <video autoplay muted playsinline></video>
    <p role="status">Opening the camera…</p>
    <button type="button" class="button secondary">Cancel</button>
  </div>`;
  const video = dialog.querySelector('video');
  const status = dialog.querySelector('p');
  let isCanceled = false;
  dialog.addEventListener('close', () => { isCanceled = true; });
  dialog.querySelector('button').addEventListener('click', () => dialog.close());
  document.body.append(dialog);
  dialog.showModal();

  const checkCanceled = () => {
    if (isCanceled) throw new DOMException('Capture canceled', 'AbortError');
  };
  let stream;
  try {
    stream = await openCamera();
    checkCanceled();
    video.srcObject = stream;
    await video.play();
    status.textContent = 'Preparing face recognition…';
    await loadModels();

    const descriptors = [];
    const deadline = Date.now() + 45000;
    while (descriptors.length < count) {
      checkCanceled();
      if (Date.now() > deadline) throw new Error('Could not see your face. Improve the lighting and try again.');
      const { descriptor, guidance } = await analyzeFrame(video);
      if (descriptor) descriptors.push(descriptor);
      status.textContent = guidance
        ?? (count > 1 ? `Capture ${descriptors.length} of ${count}. Keep looking.` : 'Face captured.');
      await new Promise((resolve) => setTimeout(resolve, descriptor && count > 1 ? 500 : 120));
    }
    checkCanceled();
    return descriptors;
  } finally {
    stream?.getTracks().forEach((track) => track.stop());
    dialog.remove();
  }
}
