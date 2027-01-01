/**
 * A 3D model on screen: turned by dragging, moved closer with the wheel.
 *
 * Loaded only when a model is opened (`React.lazy` in Viewer.tsx and
 * ProjectFiles.tsx): three.js is larger than the rest of the studio's page.
 */

import { useEffect, useRef, useState } from 'react'
import {
  ACESFilmicToneMapping, Box3, PerspectiveCamera, PMREMGenerator, Scene, Vector3, WebGLRenderer, type Material, type Mesh, type Texture,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { translate } from './locale-store.ts'
import css from './MeshView.module.css'

/** Sharper than this a model only costs more: a phone asks for three. */
const MAX_PIXEL_RATIO = 2
/** The camera's vertical angle, in degrees: narrow, so an object is not distorted. */
const FIELD_OF_VIEW = 35

/** Free the graphics memory a loaded scene holds; three.js never does by itself. */
function disposeOf(scene: Scene): void {
  scene.traverse((object) => {
    const mesh = object as Partial<Mesh>
    mesh.geometry?.dispose()
    const materials: readonly Material[] = mesh.material === undefined ? [] : Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of materials) {
      for (const value of Object.values(material)) if ((value as Texture | null)?.isTexture === true) (value as Texture).dispose()
      material.dispose()
    }
  })
  scene.environment?.dispose()
}

/**
 * A model the user can turn.
 * @param props.src - the `.glb` address.
 * @param props.label - what a screen reader calls it.
 */
export function MeshView({ src, label }: { src: string; label: string }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    const host = hostRef.current
    if (host === null) return
    setState('loading')
    let renderer: WebGLRenderer
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      // No WebGL on this machine: the file can still be downloaded.
      setState('failed')
      return
    }
    let gone = false
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO))
    host.append(renderer.domElement)
    const scene = new Scene()
    const room = new PMREMGenerator(renderer)
    scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture
    room.dispose()
    const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.01, 100)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    // It turns by itself until it is touched, so its depth is seen at once.
    controls.autoRotate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    controls.autoRotateSpeed = 1.5
    controls.addEventListener('start', () => { controls.autoRotate = false })

    const fit = (): void => {
      const { clientWidth: width, clientHeight: height } = host
      if (width === 0 || height === 0) return
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderer.setSize(width, height, false)
    }
    const sized = new ResizeObserver(fit)
    sized.observe(host)
    fit()

    new GLTFLoader().loadAsync(src).then((model) => {
      if (gone) {
        const late = new Scene()
        late.add(model.scene)
        disposeOf(late)
        return
      }
      const box = new Box3().setFromObject(model.scene)
      const size = box.getSize(new Vector3()).length() || 1
      model.scene.position.sub(box.getCenter(new Vector3()))
      scene.add(model.scene)
      // The whole object in the narrower side of the frame, seen a little from above.
      const distance = size / 2 / Math.sin((FIELD_OF_VIEW / 2) * Math.PI / 180) / Math.min(1, camera.aspect)
      camera.near = distance / 100
      camera.far = distance * 10
      camera.position.set(0.45, 0.3, 1).setLength(distance)
      camera.updateProjectionMatrix()
      controls.minDistance = distance / 10
      controls.maxDistance = distance * 3
      setState('ready')
    }, () => { if (!gone) setState('failed') })

    renderer.setAnimationLoop(() => {
      controls.update()
      renderer.render(scene, camera)
    })
    return () => {
      gone = true
      renderer.setAnimationLoop(null)
      sized.disconnect()
      controls.dispose()
      disposeOf(scene)
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }, [src])

  return (
    <div ref={hostRef} className={css.mesh} role="img" aria-label={label} data-mesh-state={state}>
      {state !== 'ready' && <p className={css.note}>{translate(state === 'loading' ? 'imagine.meshLoading' : 'imagine.meshFailed')}</p>}
    </div>
  )
}
