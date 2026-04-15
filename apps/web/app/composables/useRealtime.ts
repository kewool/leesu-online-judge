import { io, type Socket } from 'socket.io-client'

export function useRealtime() {
  const config = useRuntimeConfig()
  let socket: Socket | null = null

  function connect() {
    if (socket) return socket
    socket = io(`${config.public.apiBaseUrl}/realtime`, {
      withCredentials: true,
      transports: ['websocket'],
    })
    return socket
  }

  function disconnect() {
    socket?.disconnect()
    socket = null
  }

  return {
    connect,
    disconnect,
  }
}
