import AsyncStorage from '@react-native-async-storage/async-storage';
import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';

const API_URL = 'https://blacktokki.kro.kr';

const needRefresh = (response?: AxiosResponse<any, any>) => {
  return (
    (response?.status === 401 || response?.status === 403) &&
    !/\/(login|logout|api\/v1\/user\/(google|token\/refresh))\/?$/.test(response.config.url ?? '')
  );
};

const allAxios: AxiosInstance[] = [];

export const axiosCreate = (service: string) => {
  const baseURL = `${API_URL}/${service}/`;
  const defaultOption: AxiosRequestConfig = {
    baseURL,
    withCredentials: true,
    headers: {},
  };
  const _axios = axios.create(defaultOption);
  _axios.interceptors.response.use(
    (response) => response,
    async (error: any) => {
      if (needRefresh(error.response)) {
        await refreshToken();
      }
      return Promise.reject(error);
    }
  );
  allAxios.push(_axios);
  return _axios;
};

const account = axiosCreate('account');

export const refreshToken = async (resetRoles?: boolean) => {
  const token = await getToken();
  if (token) {
    try {
      const r = await account.post(
        '/api/v1/user/token/refresh',
        { token, resetRoles },
        { headers: { Authorization: '' } }
      );
      if (r.status === 200) {
        await setToken(r.data);
      } else {
        await setToken(null);
      }
    } catch (error) {
      await setToken(null);
    }
  }
};

export const setToken = async (token: string | null) => {
  allAxios.forEach((_axios) => {
    if (token) _axios.defaults.headers['Authorization'] = `JWT ${token}`;
    else delete _axios.defaults.headers['Authorization'];
  });
  if (token) await AsyncStorage.setItem('Authorization', token);
  else await AsyncStorage.removeItem('Authorization');
};

export const getToken = async () => {
  const token = await AsyncStorage.getItem('Authorization');
  allAxios.forEach((_axios) => {
    _axios.defaults.headers['Authorization'] = token ? `JWT ${token}` : null;
  });
  return token;
};

export const setLocal = async (isLocal: boolean) => {
  await AsyncStorage.setItem('Authorization:Local', isLocal ? 'true' : 'false');
};

export const getLocal = async () => {
  const isLocal = await AsyncStorage.getItem('Authorization:Local');
  return isLocal !== 'false';
};

export default account;
