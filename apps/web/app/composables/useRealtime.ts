import { io, type Socket } from 'socket.io-client'

export function useRealtime() {
  const config = useRuntimeConfig()
  const { refreshSession } = useSession()
  let socket: Socket | null = null

  async function connect() {
    if (socket) {
      return socket
    }

    let token = getAccessToken()
    if (!token) {
      const refreshed = await refreshSession()
      if (refreshed) {
        token = getAccessToken()
      }
    }

    socket = io(`${config.public.apiBaseUrl}/realtime`, {
      withCredentials: true,
      transports: ['websocket'],
      auth: token ? { token } : undefined,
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
