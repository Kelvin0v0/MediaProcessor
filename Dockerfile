# Build backend
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS backend-build
WORKDIR /src
COPY backend/ImageApi/ImageApi.csproj backend/ImageApi/
RUN dotnet restore backend/ImageApi/ImageApi.csproj
COPY backend/ ./backend/
RUN dotnet publish backend/ImageApi/ImageApi.csproj -c Release -o /app/publish

# Final runtime image
FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS final
WORKDIR /app
COPY --from=backend-build /app/publish ./
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080
EXPOSE 443
ENTRYPOINT ["dotnet", "ImageApi.dll"]
